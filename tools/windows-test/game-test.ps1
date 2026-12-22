# Freelancer Trader: test of what can be read from a running game.
#
# Run on the Windows PC, in single player, with Freelancer already started:
#   powershell -ExecutionPolicy Bypass -File game-test.ps1
#
# It watches the game's memory and save folder and logs every change. It changes nothing
# unless you press W, which adds 1,000 credits after backing up your saves.
# Everything goes into a "results" folder next to this script, copies of changed saves included.
#
# Memory addresses: biqqles/flair (MPL-2.0), for Freelancer 1.1.

param([string]$SaveFolder = "")

$ErrorActionPreference = "Stop"

if (-not [Environment]::Is64BitProcess) {
    Write-Host "Please use the normal 64-bit PowerShell, not the (x86) one."
    exit 1
}

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class GameMemory
{
    [StructLayout(LayoutKind.Sequential)]
    struct Region
    {
        public ulong BaseAddress, AllocationBase;
        public uint AllocationProtect, Pad1;
        public ulong Size;
        public uint State, Protect, Type, Pad2;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool ReadProcessMemory(IntPtr process, IntPtr address, byte[] buffer, IntPtr size, out IntPtr done);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool WriteProcessMemory(IntPtr process, IntPtr address, byte[] buffer, IntPtr size, out IntPtr done);
    [DllImport("kernel32.dll")]
    static extern IntPtr VirtualQueryEx(IntPtr process, IntPtr address, out Region region, IntPtr size);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "K32GetMappedFileNameW")]
    static extern uint GetMappedFileName(IntPtr process, IntPtr address, StringBuilder name, uint size);

    // Query and read only.
    public static IntPtr OpenForReading(int pid) { return OpenProcess(0x0410, false, pid); }

    public static byte[] Read(IntPtr process, long address, int size)
    {
        byte[] buffer = new byte[size];
        IntPtr done;
        if (!ReadProcessMemory(process, new IntPtr(address), buffer, new IntPtr(size), out done)) return null;
        return done.ToInt64() == size ? buffer : null;
    }

    public static bool WriteInt(int pid, long address, int value)
    {
        IntPtr process = OpenProcess(0x0438, false, pid);
        if (process == IntPtr.Zero) return false;
        try
        {
            IntPtr done;
            return WriteProcessMemory(process, new IntPtr(address), BitConverter.GetBytes(value), new IntPtr(4), out done)
                && done.ToInt64() == 4;
        }
        finally { CloseHandle(process); }
    }

    // Every aligned place in writable memory that holds this number.
    public static long[] Find(IntPtr process, int value, int limit)
    {
        List<long> found = new List<long>();
        long address = 0;
        Region region;
        IntPtr regionSize = new IntPtr(Marshal.SizeOf(typeof(Region)));
        while (address < 0x100000000L && found.Count < limit
            && VirtualQueryEx(process, new IntPtr(address), out region, regionSize) != IntPtr.Zero)
        {
            bool writable = region.State == 0x1000 && (region.Protect & 0x100) == 0 && (region.Protect & 0xCC) != 0;
            long start = (long)region.BaseAddress;
            long end = start + (long)region.Size;
            if (writable)
            {
                for (long at = start; at < end && found.Count < limit; at += 0x100000)
                {
                    byte[] block = Read(process, at, (int)Math.Min(0x100000, end - at));
                    if (block == null) continue;
                    for (int i = 0; i + 4 <= block.Length && found.Count < limit; i += 4)
                        if (BitConverter.ToInt32(block, i) == value) found.Add(at + i);
                }
            }
            if (end <= address) break;
            address = end;
        }
        return found.ToArray();
    }

    // Which program file an address belongs to, or "heap".
    public static string Owner(IntPtr process, long address)
    {
        StringBuilder name = new StringBuilder(1024);
        if (GetMappedFileName(process, new IntPtr(address), name, 1024) == 0) return "heap";
        string path = name.ToString();
        return path.Substring(path.LastIndexOf('\\') + 1);
    }
}
'@

$Address = @{
    Name = 0x6732F0; Credits = 0x673364; Text = 0x66DC60
    LoggedIn = 0x67E9D4; SinglePlayer = 0x67334C; InSpace = 0x673560
}

$results = Join-Path $PSScriptRoot ("results\" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Force $results | Out-Null
$logFile = Join-Path $results "log.txt"

function Log([string]$text) {
    $line = "{0}  {1}" -f (Get-Date -Format "HH:mm:ss.f"), $text
    Write-Host $line
    Add-Content -Path $logFile -Value $line -Encoding UTF8
}

function Read-Int([int]$at) {
    $bytes = [GameMemory]::Read($script:process, $at, 4)
    if ($null -eq $bytes) { return $null }
    return [BitConverter]::ToInt32($bytes, 0)
}

function Read-Text([int]$at, [int]$characters) {
    $bytes = [GameMemory]::Read($script:process, $at, $characters * 2)
    if ($null -eq $bytes) { return "" }
    return ([Text.Encoding]::Unicode.GetString($bytes) -split "`0")[0]
}

# --- Find the game ---------------------------------------------------------------------------

Write-Host "Looking for Freelancer. Start the game if it isn't running."
while ($true) {
    $game = Get-Process -Name "Freelancer" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($game) { break }
    Start-Sleep -Seconds 1
}

$script:process = [GameMemory]::OpenForReading($game.Id)
if ($script:process -eq [IntPtr]::Zero) {
    Log "Windows refused access to the game. If Freelancer runs as administrator, run PowerShell as administrator too."
    exit 1
}

$exe = $game.Path
Log "Game: $exe"
Log ("Game file SHA-256: " + (Get-FileHash $exe -Algorithm SHA256).Hash)
$exeFolder = Split-Path $exe
foreach ($file in "Freelancer.exe", "Server.dll", "Common.dll") {
    $path = Join-Path $exeFolder $file
    if (Test-Path $path) {
        $v = (Get-Item $path).VersionInfo
        Log ("{0} version {1}.{2}.{3}.{4}" -f $file, $v.FileMajorPart, $v.FileMinorPart, $v.FileBuildPart, $v.FilePrivatePart)
    }
}

# --- Find the saves (HD Edition lets the player move them) -----------------------------------

if (-not $SaveFolder) {
    $folderName = "Freelancer"
    $inGameFolder = $false
    $ini = Join-Path $exeFolder "flplusplus.ini"
    if (Test-Path $ini) {
        foreach ($line in Get-Content $ini) {
            if ($line -match '^\s*save_folder_name\s*=\s*(.+?)\s*$') { $folderName = $Matches[1] }
            if ($line -match '^\s*save_in_directory\s*=\s*true') { $inGameFolder = $true }
        }
    }
    if ($inGameFolder) { $root = Join-Path (Split-Path $exeFolder) "SAVE" }
    else { $root = Join-Path ([Environment]::GetFolderPath("MyDocuments")) "My Games\$folderName" }
    $SaveFolder = Join-Path $root "Accts\SinglePlayer"
}
if (Test-Path $SaveFolder) { Log "Saves: $SaveFolder" }
else { Log "SAVE FOLDER NOT FOUND: $SaveFolder. Find the folder with your .fl files and pass it with -SaveFolder." }

function Get-Saves {
    if (Test-Path $SaveFolder) { Get-ChildItem -Path $SaveFolder -Filter "*.fl" -File -ErrorAction SilentlyContinue }
}

function Get-Stamp($file) { "{0}/{1}" -f $file.LastWriteTimeUtc.Ticks, $file.Length }

function Get-SaveSummary([string]$path) {
    $text = [Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes($path))
    if ($text.StartsWith("FLS1")) { return "ENCRYPTED" }
    $parts = @()
    foreach ($field in "money", "system", "base", "ship_archetype", "pos") {
        $found = [regex]::Match($text, "(?im)^\s*$field\s*=[ \t]*([^\r\n]*)")
        if ($found.Success) { $parts += "$field=" + $found.Groups[1].Value.Trim() } else { $parts += "$field=(none)" }
    }
    foreach ($field in "house", "visit", "cargo") {
        $parts += "$field lines=" + [regex]::Matches($text, "(?im)^\s*$field\s*=").Count
    }
    return $parts -join "; "
}

# --- What the keys do ------------------------------------------------------------------------

$script:places = @()

function Log-Places {
    if ($script:places.Count -eq 0) { return }
    Log "Places that held your credits when first searched, grouped by what they hold now:"
    $script:places |
        ForEach-Object { New-Object PSObject -Property @{ At = $_; Value = (Read-Int64Address $_) } } |
        Group-Object Value | ForEach-Object {
            $where = $_.Group | Select-Object -First 60 | ForEach-Object { "0x{0:X} ({1})" -f $_.At, [GameMemory]::Owner($script:process, $_.At) }
            Log ("  {0}: {1}" -f $_.Name, ($where -join ", "))
        }
}

function Read-Int64Address([long]$at) {
    $bytes = [GameMemory]::Read($script:process, $at, 4)
    if ($null -eq $bytes) { return "unreadable" }
    return [BitConverter]::ToInt32($bytes, 0)
}

function Ask-Credits {
    $typed = (Read-Host "How many credits does the GAME show right now?") -replace '[^\d]', ''
    $number = 0
    if (-not [int]::TryParse($typed, [ref]$number)) { Log "No number typed, skipped."; return $null }
    return $number
}

function Compare-Credits {
    $shown = Ask-Credits
    if ($null -eq $shown) { return }
    $read = Read-Int $Address.Credits
    if ($shown -eq $read) { $verdict = "MATCH" } else { $verdict = "DIFFERENT" }
    Log "CHECK: game shows $shown, memory says $read. $verdict"
    if ($script:places.Count -eq 0) {
        Log "Searching memory for $shown..."
        $script:places = @([GameMemory]::Find($script:process, $shown, 500))
        Log ("Found in {0} places." -f $script:places.Count)
    }
    Log-Places
}

function Add-TestCredits {
    if (-not (Read-Int $Address.LoggedIn) -or -not (Read-Int $Address.SinglePlayer)) {
        Log "WRITE REFUSED: memory doesn't say that a single-player game is loaded."; return
    }
    if (Read-Int $Address.InSpace) { Log "WRITE REFUSED: dock at a base first."; return }
    $shown = Ask-Credits
    if ($null -eq $shown) { return }
    $read = Read-Int $Address.Credits
    if ($shown -ne $read) { Log "WRITE REFUSED: game shows $shown but memory says $read, so the address is wrong. Press C instead."; return }

    if (-not (Test-Path $SaveFolder)) { Log "WRITE REFUSED: can't back up your saves, because their folder wasn't found."; return }
    $backup = Join-Path $results "saves-before-write"
    if (-not (Test-Path $backup)) {
        Copy-Item -Path $SaveFolder -Destination $backup -Recurse
        Log "Saves backed up to $backup"
    }

    Log "Searching memory for $shown before the write..."
    $script:places = @([GameMemory]::Find($script:process, $shown, 500))
    Log ("Found in {0} places." -f $script:places.Count)

    if ((Read-Int $Address.Credits) -ne $shown) { Log "WRITE REFUSED: credits changed meanwhile."; return }
    $target = $shown + 1000
    $ok = [GameMemory]::WriteInt($game.Id, $Address.Credits, $target)
    Log "WRITE: $shown -> $target, accepted by Windows: $ok"
    Start-Sleep -Seconds 2
    Log ("Two seconds later memory says {0}" -f (Read-Int $Address.Credits))
    Log-Places
}

function Show-Keys {
    Write-Host ""
    Write-Host "Watching. Click this window, then press:"
    Write-Host "  C  compare the credits the game shows with memory"
    Write-Host "  W  add 1,000 credits (docked only, saves are backed up first)"
    Write-Host "  N  write a note in the log"
    Write-Host "  Q  finish"
    Write-Host ""
}

# --- Watch -----------------------------------------------------------------------------------

$seenSaves = @{}
foreach ($file in Get-Saves) {
    $seenSaves[$file.FullName] = Get-Stamp $file
    try { Log ("Existing save {0} ({1}): {2}" -f $file.Name, $file.LastWriteTime, (Get-SaveSummary $file.FullName)) }
    catch { Log ("Existing save {0} could not be read: {1}" -f $file.Name, $_.Exception.Message) }
}

Show-Keys
$last = @{}
$copyNumber = 0

while (-not $game.HasExited) {
    $now = [ordered]@{
        "Game loaded"   = Read-Int $Address.LoggedIn
        "Single player" = Read-Int $Address.SinglePlayer
        "Character"     = Read-Text $Address.Name 24
        "In space"      = Read-Int $Address.InSpace
        "Credits"       = Read-Int $Address.Credits
    }
    foreach ($key in $now.Keys) {
        if (-not $last.ContainsKey($key) -or $last[$key] -ne $now[$key]) {
            Log ("{0}: {1} -> {2}" -f $key, $last[$key], $now[$key])
            if ($key -eq "In space") { Log ("  text on screen: " + (Read-Text $Address.Text 128)) }
            $last[$key] = $now[$key]
        }
    }

    foreach ($file in Get-Saves) {
        $stamp = Get-Stamp $file
        if ($seenSaves[$file.FullName] -eq $stamp) { continue }
        try {
            $summary = Get-SaveSummary $file.FullName
            $copyNumber++
            Copy-Item $file.FullName (Join-Path $results ("{0:000}-{1}" -f $copyNumber, $file.Name))
            Log ("SAVED {0}: {1}" -f $file.Name, $summary)
            $seenSaves[$file.FullName] = $stamp
        }
        catch { } # The game is still writing it: try again on the next round.
    }

    if ([Console]::KeyAvailable) {
        $key = [Console]::ReadKey($true).Key
        try {
            if ($key -eq "C") { Compare-Credits; Show-Keys }
            elseif ($key -eq "W") { Add-TestCredits; Show-Keys }
            elseif ($key -eq "N") { Log ("NOTE: " + (Read-Host "Note")); Show-Keys }
            elseif ($key -eq "Q") { break }
        }
        catch { Log ("Error: " + $_.Exception.Message) }
    }
    Start-Sleep -Milliseconds 300
}

Log "Finished. Results are in $results"
