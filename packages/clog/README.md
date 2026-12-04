# clog

Structured, runtime-agnostic logging (Cloudflare Workers, browsers, Bun). Loggers are immutable:
`child` and `with` return new loggers. Records go to **sinks**, which are plain functions.

```ts
import { alertSink, consoleSink, createLogger } from "clog";

const log = createLogger({
	level: "Information", // minimum level; "None" logs nothing
	fields: { service: "gallery" }, // on every record
	sinks: [consoleSink()], // default
});

log.info("Uploaded photo", { photo: id });
log.error("Upload failed", { photo: id, error }); // `error` is serialized
log.warn("Slow query", new Error("timeout")); // or pass an Error directly
```

## Levels

`Trace` < `Debug` < `Information` < `Warning` < `Error` < `Critical`. Methods: `trace`, `debug`,
`info`, `warn`, `error`, `critical`, plus `log(level, message, context?)` and
`enabled(level)`. The old `logError(...args)` style methods still work (deprecated).

## Records

Every sink receives a frozen record:

```ts
{ level, message, time, fields, error? } // error: { name, message, stack?, cause? }
```

## Sinks

- `consoleSink({ format })`: `object` (default, one object per line, which Workers observability
  indexes), `json`, or `text` (with an optional `formatter`). Uses `console.debug/info/warn/error`
  by level.
- `alertSink({ alerts, level, source, ... })`: emails through the `alerts` worker (see below).
- Your own: `(record) => void | Promise<unknown>`.

A sink that throws or rejects never affects the caller or the other sinks. A promise a sink
returns is handed to the logger's `waitUntil`.

## In a Worker, with alerts

```ts
import { alertSink, consoleSink, createLogger } from "clog";

export class Gallery extends WorkerEntrypoint<Env> {
	// Per request: `waitUntil` keeps the isolate alive while an alert sends.
	log = createLogger({
		fields: { service: "gallery" },
		waitUntil: (promise) => this.ctx.waitUntil(promise),
		sinks: [consoleSink(), alertSink({ alerts: this.env.ALERTS, source: "gallery" })],
	});

	async upload() {
		try {
			// ...
		} catch (error) {
			this.log.error("Upload failed", { error }); // logged, and emailed
		}
	}
}
```

`alertSink` options:

| Option | Default | |
| --- | --- | --- |
| `alerts` | required | A service binding to the `alerts` worker (`{ alert(subject, message) }`) |
| `level` | `"Error"` | Lowest level that alerts |
| `source` | | Shown in the subject: `[gallery] ERROR: Upload failed` |
| `subject`, `body` | | Custom formatting from the record |
| `dedupeMs` | 5 min | The same message isn't re-sent within this window |
| `maxPerWindow` / `windowMs` | 10 / 10 min | Cap on alerts per isolate |
| `waitUntil` | logger's | Where the send promise goes |
| `onError` | `console.error` | Send failures are reported here, never thrown |

The rate limits live in the sink's closure, so they're per isolate: create the sink once per
isolate (module scope or a long-lived object) if you want them to span requests.
