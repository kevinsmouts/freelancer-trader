import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseIni, type IniSection } from "./ini.ts";

/**
 * Files in a Freelancer install, looked up the way Windows does: paths use backslashes
 * and ignore case (`equipment\goods.ini` is `DATA/EQUIPMENT/goods.ini` on disk).
 */
export class InstallFiles {
  readonly root: string;
  private listings = new Map<string, Map<string, string>>();

  constructor(root: string) {
    this.root = root;
  }

  /** Absolute path of a file given relative to the install root, or undefined if it isn't there. */
  resolve(relative: string): string | undefined {
    let dir = this.root;
    for (const part of relative.split(/[\\/]+/).filter((p) => p && p !== ".")) {
      const match = this.list(dir).get(part.toLowerCase());
      if (!match) return undefined;
      dir = join(dir, match);
    }
    return dir;
  }

  readBytes(relative: string): Buffer | undefined {
    const path = this.resolve(relative);
    return path ? readFileSync(path) : undefined;
  }

  /** Parsed INI file, or undefined if it isn't there. */
  readIni(relative: string): IniSection[] | undefined {
    const bytes = this.readBytes(relative);
    if (!bytes) return undefined;
    if (bytes.subarray(0, 4).toString("latin1") === "BINI") {
      throw new Error(
        `${relative} is in the game's binary INI format (BINI), which this script doesn't read yet. ` +
          `Installs like Freelancer HD Edition ship plain-text files.`,
      );
    }
    return parseIni(bytes.toString("latin1"));
  }

  private list(dir: string): Map<string, string> {
    let listing = this.listings.get(dir);
    if (!listing) {
      listing = new Map();
      try {
        for (const name of readdirSync(dir)) listing.set(name.toLowerCase(), name);
      } catch {
        // Not a directory, or not there: an empty listing makes resolve() return undefined.
      }
      this.listings.set(dir, listing);
    }
    return listing;
  }
}

/** Join an INI-style relative path onto a directory, keeping backslash style. */
export function joinGamePath(dir: string, relative: string): string {
  return `${dir.replace(/[\\/]+$/, "")}\\${relative}`;
}

/** Directory part of an INI-style path. */
export function gameDirname(path: string): string {
  const i = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return i === -1 ? "" : path.slice(0, i);
}
