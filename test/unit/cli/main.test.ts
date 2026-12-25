import { rowOf } from '@match-kit/isa/armv4t';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RomliftInvariantError } from '../../../src/api/rom.ts';
import { ExitCode } from '../../../src/cli/exit-codes.ts';
import { main } from '../../../src/cli/main.ts';
import { commandHelp, usageText } from '../../../src/cli/registry.ts';
import type { CommandSpec } from '../../../src/cli/registry.ts';
import { FAKE_COMMANDS, capturingIo, scanFake } from './fake.ts';

test('no arguments, --help and -h print usage to stdout and exit 0', async () => {
  for (const argv of [[], ['--help'], ['-h'], ['--help', 'scan']]) {
    const io = capturingIo();
    assert.equal(await main(argv, io, FAKE_COMMANDS), ExitCode.ok);
    assert.deepEqual(io.out, [usageText(FAKE_COMMANDS)]);
    assert.deepEqual(io.err, []);
  }
});

test('<command> --help prints that command help and does not run it', async () => {
  const io = capturingIo();
  assert.equal(await main(['scan', 'x.gba', '--help'], io, FAKE_COMMANDS), ExitCode.ok);
  assert.deepEqual(io.out, [commandHelp(scanFake)]);
  assert.deepEqual(io.calls, []);
});

test('a parse error prints the message and usage to stderr and exits 2', async () => {
  const io = capturingIo();
  assert.equal(await main(['nope'], io, FAKE_COMMANDS), ExitCode.usage);
  assert.deepEqual(io.out, []);
  assert.deepEqual(io.err, [`romlift: unknown command 'nope'\n\n${usageText(FAKE_COMMANDS)}`]);
});

test("a known command's parse error names that command's help, not the whole usage", async () => {
  for (const [argv, message] of [
    [['scan', '--rom'], "option '--rom' needs a value <path>"],
    [['scan', '--bogus'], "unknown option '--bogus' for command 'scan'"],
    [['scan', '-x'], "unknown option '-x' for command 'scan'"],
    [['zeta', 'extra'], "unexpected argument 'extra' for command 'zeta'"],
  ] as const) {
    const io = capturingIo();
    assert.equal(await main(argv, io, FAKE_COMMANDS), ExitCode.usage);
    assert.deepEqual(io.out, []);
    assert.deepEqual(io.err, [`romlift: ${message}\nRun 'romlift ${argv[0]} --help' for its options.\n`]);
  }
});

test('--version, -V and -v print the version; help and help <command> print the usage and that help', async () => {
  for (const flag of ['--version', '-V', '-v']) {
    const io = capturingIo();
    assert.equal(await main([flag], io, FAKE_COMMANDS), ExitCode.ok, flag);
    assert.match(io.out.join(''), /^romlift \d+\.\d+\.\d+\S*\n$/, flag);
    assert.deepEqual(io.err, []);
  }
  const usage = capturingIo();
  assert.equal(await main(['help'], usage, FAKE_COMMANDS), ExitCode.ok);
  assert.deepEqual(usage.out, [usageText(FAKE_COMMANDS)]);
  const help = capturingIo();
  assert.equal(await main(['help', 'scan'], help, FAKE_COMMANDS), ExitCode.ok);
  assert.deepEqual(help.out, [commandHelp(scanFake)]);
  assert.deepEqual(help.calls, []);
  // What follows the command's name never makes help run the command.
  for (const rest of [['rom.gba'], ['rom.gba', 'dir', '--write'], ['--json']]) {
    const extra = capturingIo();
    assert.equal(await main(['help', 'scan', ...rest], extra, FAKE_COMMANDS), ExitCode.ok);
    assert.deepEqual(extra.out, [commandHelp(scanFake)]);
    assert.deepEqual(extra.calls, []);
  }
  const unknown = capturingIo();
  assert.equal(await main(['help', 'nope'], unknown, FAKE_COMMANDS), ExitCode.usage);
  assert.match(unknown.err.join(''), /^romlift: unknown command 'nope'\n\nUsage: romlift /);
});

test('with --json a usage error and a bug still end in NDJSON: the diagnostic, then the summary', async () => {
  const records = (io: { readonly out: readonly string[] }): unknown[] =>
    io.out
      .join('')
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line) as unknown);
  const usage = capturingIo();
  assert.equal(await main(['scan', '--bogus', '--json'], usage, FAKE_COMMANDS), ExitCode.usage);
  assert.match(usage.out.join(''), /\n$/);
  assert.deepEqual(records(usage), [
    { type: 'diagnostic', code: 'E_USAGE', severity: 'error', message: "unknown option '--bogus' for command 'scan'" },
    { type: 'summary', ok: false, exitCode: 2 },
  ]);
  assert.equal(usage.err.length, 1, 'the text stays on stderr');
  const unknown = capturingIo();
  assert.equal(await main(['nope', '--json'], unknown, FAKE_COMMANDS), ExitCode.usage);
  assert.deepEqual(records(unknown).at(-1), { type: 'summary', ok: false, exitCode: 2 });
  const bug = capturingIo();
  const throwing: CommandSpec = {
    name: 'invariant',
    summary: 'Throws RomliftInvariantError',
    usage: 'invariant [--json]',
    positionals: [],
    options: [{ name: 'json', kind: 'boolean', summary: 'Prints NDJSON' }],
    run: async () => {
      throw new RomliftInvariantError('the tiling has a hole\nat 0x08000000');
    },
  };
  assert.equal(await main(['invariant', '--json'], bug, [throwing]), ExitCode.internal);
  assert.deepEqual(records(bug), [
    {
      type: 'diagnostic',
      code: 'E_INTERNAL',
      severity: 'error',
      message: 'invariant violated: RomliftInvariantError: the tiling has a hole at 0x08000000',
    },
    { type: 'summary', ok: false, exitCode: 70 },
  ]);
  const afterTerminator = capturingIo();
  assert.equal(await main(['zeta', '--', '--json'], afterTerminator, FAKE_COMMANDS), ExitCode.usage);
  assert.deepEqual(afterTerminator.out, [], 'a --json after -- is an argument, not the flag');
});

test('the command runs with its parsed arguments and the io', async () => {
  const io = capturingIo();
  assert.equal(await main(['scan', 'a.gba', '--disable', 'r'], io, FAKE_COMMANDS), ExitCode.ok);
  assert.deepEqual(io.out, ['scanned a.gba\n']);
  assert.equal(io.calls.length, 1);
  assert.deepEqual(io.calls[0]?.repeated, { disable: ['r'] });
});

test('exit codes 0, 1, 2 and 3 propagate from the command', async () => {
  const cases: readonly (readonly [string, ExitCode])[] = [
    ['zeta', ExitCode.ok],
    ['fails', ExitCode.errors],
    ['usage-fail', ExitCode.usage],
    ['check', ExitCode.verifyFailed],
  ];
  for (const [name, code] of cases) {
    const io = capturingIo();
    assert.equal(await main([name], io, FAKE_COMMANDS), code, name);
    assert.equal(io.calls.length, 1, name);
    assert.deepEqual(io.err, [], name);
  }
});

test('a thrown RomliftInvariantError prints one stderr line and exits 70', async () => {
  const io = capturingIo();
  assert.equal(await main(['invariant'], io, FAKE_COMMANDS), ExitCode.internal);
  assert.deepEqual(io.out, []);
  assert.deepEqual(io.err, [
    'romlift: invariant violated: RomliftInvariantError: the tiling has a hole at 0x08000000\n',
  ]);
});

test("a broken invariant of the instruction set (IsaInvariantError, D121) is reported as romlift's own are", async () => {
  const io = capturingIo();
  const command: CommandSpec = {
    name: 'isa-invariant',
    summary: "Throws the instruction set's IsaInvariantError",
    usage: 'isa-invariant',
    positionals: [],
    options: [],
    run: async () => {
      rowOf('thumb.no_such_row');
      return ExitCode.ok;
    },
  };
  assert.equal(await main(['isa-invariant'], io, [command]), ExitCode.internal);
  assert.deepEqual(io.out, []);
  assert.deepEqual(io.err, [
    "romlift: invariant violated: IsaInvariantError: unknown instruction spec 'thumb.no_such_row'\n",
  ]);
});

test('any other throw, and a return that is not an exit code, exit 70 with one line', async () => {
  const io = capturingIo();
  assert.equal(await main(['crash'], io, FAKE_COMMANDS), ExitCode.internal);
  assert.deepEqual(io.err, ['romlift: internal error: TypeError: x is undefined\n']);
  const io2 = capturingIo();
  assert.equal(await main(['bogus'], io2, FAKE_COMMANDS), ExitCode.internal);
  assert.deepEqual(io2.err, [
    "romlift: invariant violated: RomliftInvariantError: command 'bogus' returned 42, not an exit code\n",
  ]);
});

test('main defaults to the shipped COMMANDS', async () => {
  const io = capturingIo();
  assert.equal(await main(['--help'], io), ExitCode.ok);
  assert.match(io.out.join(''), /^Usage: romlift <command> \[options\]\n/);
});
