#!/usr/bin/env node
if (process.env.SPEC_DEBUG_WARNINGS !== '1') {
  const origEmitWarning = process.emitWarning.bind(process);
  process.emitWarning = function emitWarningFiltered(warning, ...args) {
    const msg = typeof warning === 'string' ? warning : warning?.message || '';
    const type =
      typeof warning === 'object' && warning !== null && warning.name
        ? warning.name
        : typeof args[0] === 'string'
          ? args[0]
          : typeof args[0] === 'object' && args[0] !== null
            ? args[0].type || ''
            : '';
    if (type === 'ExperimentalWarning' && /sqlite/i.test(msg)) {
      return;
    }
    return origEmitWarning(warning, ...args);
  };
}

const { runCli } = await import('../src/cli.mjs');
process.exitCode = await runCli(process.argv.slice(2));
