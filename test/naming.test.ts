import { expect, it } from "vitest";
import { encodeChezmoiSourcePath as encode, decodeChezmoiSourcePath as decode } from "../src/chezmoi/naming.js";

it("orders native prefixes and filename suffix", () => {
  expect(encode(".gemini/dot_skills/.run.sh", { privateMode:true, executable:true, isTemplate:true }))
    .toBe("dot_gemini/literal_dot_skills/private_executable_dot_run.sh.tmpl");
});

it.each([".config/private_one/literal_foo", "exact_dir/executable_sh", "dot_test/empty_item", ".a/.dot_foo",
  "remove_name", "external_path/modify_x", "config.tmpl", "config.literal", "中文/脚本.sh"])("round-trips %s", targetRelPath => {
  for (const privateMode of [false,true]) for (const executable of [false,true]) for (const isTemplate of [false,true]) {
    const opts = { executable, isTemplate, privateMode };
    expect(decode(encode(targetRelPath, opts))).toEqual({targetRelPath, ...opts});
  }
});
