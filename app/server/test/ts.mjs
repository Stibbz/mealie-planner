// Lets the tests load src/lib/*.ts, which leave the extension out of their imports.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(spec, ctx, next) {
    if (/^\.\.?\//.test(spec) && ctx.parentURL?.endsWith('.ts') && !/\.\w+$/.test(spec)) return next(`${spec}.ts`, ctx);
    return next(spec, ctx);
  },
});
