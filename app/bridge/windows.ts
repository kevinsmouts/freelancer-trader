import koffi from "koffi";
import type { FindGame, GameModule } from "./watcher.ts";

/**
 * Reads a running game through Windows itself. Only this file needs Windows.
 * Opens the game for querying and reading, never for writing.
 */
export function windowsGameFinder(exeName: string): FindGame {
  const kernel = koffi.load("kernel32.dll");
  // Handles and addresses are plain numbers here: both fit, and the game itself is 32-bit.
  const OpenProcess = kernel.func("intptr_t __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)");
  const CloseHandle = kernel.func("int __stdcall CloseHandle(intptr_t handle)");
  const ReadProcessMemory = kernel.func(
    "int __stdcall ReadProcessMemory(intptr_t process, uintptr_t address, void *buffer, size_t size, void *done)",
  );
  const CreateToolhelp32Snapshot = kernel.func("intptr_t __stdcall CreateToolhelp32Snapshot(uint32_t flags, uint32_t pid)");
  const walk = {
    processes: ["Process32FirstW", "Process32NextW"],
    modules: ["Module32FirstW", "Module32NextW"],
  };
  const step = (name: string) => kernel.func(`int __stdcall ${name}(intptr_t snapshot, void *entry)`);
  const steps = { processes: walk.processes.map(step), modules: walk.modules.map(step) };

  const text = (entry: Buffer, from: number, characters: number) =>
    entry.toString("utf16le", from, from + characters * 2).split("\0")[0]!;

  /** Every entry of a snapshot. `size` is that of the entry's structure in 64-bit Windows. */
  function entries<T>(kind: "processes" | "modules", flags: number, pid: number, size: number, take: (entry: Buffer) => T): T[] {
    const snapshot = Number(CreateToolhelp32Snapshot(flags, pid));
    if (snapshot === -1) return [];
    const found: T[] = [];
    try {
      const entry = Buffer.alloc(size);
      entry.writeUInt32LE(size);
      const [first, next] = steps[kind];
      for (let more = first!(snapshot, entry); more; more = next!(snapshot, entry)) found.push(take(entry));
    } finally {
      CloseHandle(snapshot);
    }
    return found;
  }

  // PROCESSENTRY32W and MODULEENTRY32W, with TH32CS_SNAPPROCESS, and SNAPMODULE | SNAPMODULE32 for a 32-bit game.
  const processes = () => entries("processes", 0x2, 0, 568, (e) => ({ pid: e.readUInt32LE(8), name: text(e, 44, 260) }));
  const modules = (pid: number) =>
    entries("modules", 0x18, pid, 1080, (e): GameModule => ({
      name: text(e, 48, 256),
      path: text(e, 560, 260),
      base: Number(e.readBigUInt64LE(24)),
    }));

  return () => {
    const running = processes().find((p) => p.name.toLowerCase() === exeName.toLowerCase());
    if (!running) return undefined;
    const handle = Number(OpenProcess(0x0410, 0, running.pid)); // PROCESS_QUERY_INFORMATION | PROCESS_VM_READ
    if (!handle) return "denied";
    return {
      read(address, size) {
        const buffer = Buffer.alloc(size);
        return ReadProcessMemory(handle, address, buffer, size, null) ? buffer : undefined;
      },
      modules: () => modules(running.pid),
      close: () => void CloseHandle(handle),
    };
  };
}
