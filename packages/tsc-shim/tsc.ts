#!/usr/bin/env bun

const pkgJsonUrl = import.meta.resolve("tsrs/package.json");
const pkg = await Bun.file(new URL(pkgJsonUrl)).json();
const tsrsBin = Bun.fileURLToPath(new URL(pkg.bin.tsrs, pkgJsonUrl));

const proc = Bun.spawnSync([process.execPath, tsrsBin, ...Bun.argv.slice(2)], {
	stdin: "inherit",
	stdout: "inherit",
	stderr: "inherit",
});

process.exit(proc.exitCode ?? 1);
