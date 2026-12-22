# Freelancer Trader: test of what can be read from a running game.
#
# Run on the Windows PC, in single player, with Freelancer already started:
#   powershell -ExecutionPolicy Bypass -File game-test.ps1
#
# It watches the game's memory and save folder and logs every change. It changes nothing
# unless you press W (add 1,000 credits) or L (take 500), and it backs up your saves first.
# Everything goes into a "results" folder next to this script, copies of changed saves included.
#
# Memory addresses: biqqles/flair (MPL-2.0), for Freelancer 1.1.
# Player record offsets: the PlayerData layout in FLHook's FLCoreServer.h.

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

    // How far an address is from the start of the program file it belongs to.
    public static long OffsetInOwner(IntPtr process, long address)
    {
        Region region;
        IntPtr size = new IntPtr(Marshal.SizeOf(typeof(Region)));
        if (VirtualQueryEx(process, new IntPtr(address), out region, size) == IntPtr.Zero) return -1;
        return address - (long)region.AllocationBase;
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

function Read-Int([long]$at) {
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

# The game's own record of the player, kept by the server part of the game, which also runs in
# single player. What the screen shows is a copy of it.
$Field = @{ Ship = 0x264; Credits = 0x31C; System = 0x3E0; Base = 0x3EC; LastBase = 0x3F0 }
$script:record = 0
$script:inServer = $false

function Get-SavedShip {
    $newest = Get-Saves | Where-Object { $_.Name -ne "Restart.fl" } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $newest) { return $null }
    $text = [IO.File]::ReadAllText($newest.FullName)
    $found = [regex]::Match($text, "(?im)^\s*ship_archetype[ \t]*=[ \t]*(\d+)")
    if (-not $found.Success) { return $null }
    return [BitConverter]::ToInt32([BitConverter]::GetBytes([uint32]$found.Groups[1].Value), 0)
}

function Find-Record {
    $script:record = 0
    $script:inServer = $false
    $ship = Get-SavedShip
    if ($null -eq $ship) { Log "RECORD: no save tells me which ship you fly."; return }
    $shown = Read-Int $Address.Credits
    $matching = @()
    foreach ($at in [GameMemory]::Find($script:process, $ship, 5000)) {
        $start = $at - $Field.Ship
        $credits = Read-Int ($start + $Field.Credits)
        $system = Read-Int ($start + $Field.System)
        # Ids always have the top bit set, so as a signed number they are negative.
        if ($null -eq $credits -or $null -eq $system -or $system -ge 0) { continue }
        Log ("  candidate 0x{0:X}: credits={1}" -f $start, $credits)
        if ($credits -eq $shown) { $matching += $start }
    }
    if ($matching.Count -ne 1) { Log ("RECORD: {0} candidates match the {1} credits on screen, need exactly 1." -f $matching.Count, $shown); return }
    $script:record = $matching[0]
    Log ("RECORD found at 0x{0:X}" -f $script:record)
    $pointer = [BitConverter]::ToInt32([BitConverter]::GetBytes([uint32]$script:record), 0)
    # A fixed place in a program file that points at the record lets the bridge find it without a search.
    foreach ($at in [GameMemory]::Find($script:process, $pointer, 200)) {
        $owner = [GameMemory]::Owner($script:process, $at)
        if ($owner -eq "Server.dll") { $script:inServer = $true }
        if ($owner -ne "heap") { Log ("  pointed at by {0}+0x{1:X}" -f $owner, [GameMemory]::OffsetInOwner($script:process, $at)) }
    }
}

function Read-Field([string]$name) {
    if ($script:record -eq 0) { return $null }
    return Read-Int ($script:record + $Field[$name])
}

function Read-Id([string]$name) {
    $value = Read-Field $name
    if ($null -eq $value) { return $null }
    return [BitConverter]::ToUInt32([BitConverter]::GetBytes([int]$value), 0)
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
    Log ("CHECK: game shows {0}, screen copy says {1}, record says {2}" -f $shown, (Read-Int $Address.Credits), (Read-Field "Credits"))
    if ($script:record -eq 0) { Find-Record }
}

function Change-Credits([int]$change) {
    if (-not (Read-Int $Address.LoggedIn)) { Log "WRITE REFUSED: no game is loaded."; return }
    if (Read-Int $Address.InSpace) { Log "WRITE REFUSED: dock at a base first."; return }
    $shown = Ask-Credits
    if ($null -eq $shown) { return }

    if (-not (Test-Path $SaveFolder)) { Log "WRITE REFUSED: can't back up your saves, because their folder wasn't found."; return }
    $backup = Join-Path $results "saves-before-write"
    if (-not (Test-Path $backup)) {
        Copy-Item -Path $SaveFolder -Destination $backup -Recurse
        Log "Saves backed up to $backup"
    }

    # Search again each time: the game may have moved the record.
    Find-Record
    if ($script:record -eq 0) { Log "WRITE REFUSED: the player record wasn't found."; return }
    # The "Single player" address can read 0 in a single-player game, so it isn't used here. In single
    # player the server part runs inside the game and holds the record; online it runs elsewhere.
    if (-not $script:inServer) { Log "WRITE REFUSED: Server.dll doesn't point at the record, so this may not be single player."; return }
    if ((Read-Int $Address.Credits) -ne $shown -or (Read-Field "Credits") -ne $shown) {
        Log "WRITE REFUSED: the game, the screen copy and the record don't agree on your credits."; return
    }
    $target = $shown + $change
    if ($target -lt 0) { Log "WRITE REFUSED: that would leave you below zero."; return }
    $okRecord = [GameMemory]::WriteInt($game.Id, $script:record + $Field.Credits, $target)
    $okScreen = [GameMemory]::WriteInt($game.Id, $Address.Credits, $target)
    Log "WRITE: $shown -> $target, record: $okRecord, screen copy: $okScreen"
    Start-Sleep -Seconds 2
    Log ("Two seconds later: screen copy {0}, record {1}" -f (Read-Int $Address.Credits), (Read-Field "Credits"))
}

function Show-Keys {
    Write-Host ""
    Write-Host "Watching. Click this window, then press:"
    Write-Host "  C  compare the credits the game shows with memory"
    Write-Host "  W  add 1,000 credits (docked only, saves are backed up first)"
    Write-Host "  L  take 500 credits (same conditions)"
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

$last = @{}
$copyNumber = 0
$nextSearch = Get-Date
Show-Keys

while (-not $game.HasExited) {
    $loaded = Read-Int $Address.LoggedIn
    if ($script:record -ne 0) {
        # Reloading or changing ship can move or change the record: drop it when it stops looking right.
        $system = Read-Field "System"
        if (-not $loaded -or $null -eq $system -or $system -ge 0) { Log "RECORD lost."; $script:record = 0 }
    }
    if ($script:record -eq 0 -and $loaded -and (Get-Date) -ge $nextSearch) {
        try { Find-Record } catch { Log ("Search failed, will retry: " + $_.Exception.Message) }
        $nextSearch = (Get-Date).AddSeconds(20)
    }

    $now = [ordered]@{
        "Game loaded"   = Read-Int $Address.LoggedIn
        "Single player" = Read-Int $Address.SinglePlayer
        "Character"     = Read-Text $Address.Name 24
        "In space"      = Read-Int $Address.InSpace
        "Credits"       = Read-Int $Address.Credits
        "Record credits"   = Read-Field "Credits"
        "Record system"    = Read-Id "System"
        "Record base"      = Read-Id "Base"
        "Record last base" = Read-Id "LastBase"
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
            elseif ($key -eq "W") { Change-Credits 1000; Show-Keys }
            elseif ($key -eq "L") { Change-Credits -500; Show-Keys }
            elseif ($key -eq "N") { Log ("NOTE: " + (Read-Host "Note")); Show-Keys }
            elseif ($key -eq "Q") { break }
        }
        catch { Log ("Error: " + $_.Exception.Message) }
    }
    Start-Sleep -Milliseconds 300
}

Log "Finished. Results are in $results"
