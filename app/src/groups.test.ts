import { describe, expect, it } from "vitest";
import { factionKind, regionOf } from "./groups";

describe("groups", () => {
  it("reads a faction's kind from its id", () => {
    expect(["li_n_grp", "ku_p_grp", "br_m_grp", "co_ic_grp", "gd_z_grp", "fc_x_grp", "mod_thing"].map(factionKind)).toEqual([
      "official", "official", "company", "company", "guild", "criminal", "other",
    ]);
  });

  it("reads a system's region from its id", () => {
    expect(["li01", "iw03", "bw10", "ew04", "hi02", "st01", "aurora"].map(regionOf)).toEqual(["li", "iw", "bw", "ew", "ew", "", ""]);
  });
});
