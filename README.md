# Open WebUI Metrics Bar

**1.0.0** · Unofficial · MIT · No runtime dependencies

Keep the latest reply’s token counts, speed and timing next to the message box. Read a long answer without scrolling back to its first line.

![Illustration of the bar below the composer](docs/preview.svg)

**Try it offline.** Extract the entire ZIP and open [docs/demo.html](docs/demo.html) in a browser. Choose **Three-call example** to open the breakdown. You can also replay a simulated response, switch themes or preview a plugin result. The example uses the real renderer with a simulated event source. It never connects to a server. The image above is an illustration.

> **AI disclosure**  
> Open WebUI Metrics Bar was created, tested and validated with AI assistance.

## Credit

Thanks to [SmetDenis](https://github.com/SmetDenis) for creating [Token Usage & Cost Display](https://github.com/SmetDenis/openwebui-token-usage-display). This project started with a simple goal of keeping that filter’s statistics in view while reading long replies.

If you use the [filter from the Open WebUI community](https://openwebui.com/posts/token_usage_display_a94ea72f), Metrics Bar can mirror its status line beside the message box. The filter provides the figures shown in that line, including any costs. Metrics Bar also works independently with usage data reported by your backend.

## Install with Docker Compose

The existing Open WebUI service serves the bar to everyone. It keeps the original image’s startup command. Use an Open WebUI image with Python, a writable /app/build directory during build and a site served at the domain root.

1. Back up your Compose configuration and WebUI data. Keep the original image reference for rollback. Extract the ZIP beside the Compose file into a clean, persistent directory named `open-webui-metrics-bar`.
2. In your existing service, replace its `image:` line with the `build:` block below. Replace the placeholder with the exact upstream image reference you used before, preferably pinned by digest. Keep your service name, data volume, ports, environment and networks. Remove any previous metrics injection command and its script mount. A mount covering /app/build will hide the new files.

```yaml
services:
  open-webui:
    build:
      context: ./open-webui-metrics-bar
      args:
        BASE_IMAGE: "REPLACE_WITH_YOUR_ORIGINAL_IMAGE_REFERENCE"
    # Keep the rest of your existing service settings.
```

3. From your Compose directory, run the following during a maintenance window. Substitute your service name if different. This recreates Open WebUI.

```sh
docker compose config --quiet &&
docker compose up -d --build --no-deps open-webui
```

4. Hard refresh the page. Send a message in a saved chat and check that one bar appears below the composer. Open Details and compare with your backend usage.

**Updates.** Change BASE_IMAGE to upgrade WebUI, or replace the metrics directory for a bar update. Repeat step 3. Test new versions in staging first.

**Rollback.** Restore the original Compose configuration and run `docker compose up -d --no-deps --force-recreate open-webui` with the original image. Keep the data volume intact. Avoid coupling the initial install with a WebUI version change.

### Optional check before installation

From the extracted directory run `python3 -B check-build.py open-webui` with the running container name. This uses Docker Compose and a local Docker builder with access to the engine's images. It temporarily tags the current image, builds a probe, verifies the included files in a disposable container with networking disabled and removes the temporary tags. No WebUI process starts and no existing volumes are mounted. This checks packaging only. It does not test your Compose edits or live chat.

## Read the bar

Select **Details** or the **calls** button beside the latest metrics. The table shows input, output, reasoning, total tokens, prompt time, generation time and engine time for each observed call. The last row sums the available measurements. A dash means that a measurement was missing. Reasoning is included in output when reported that way by the provider.

- The bar and context indicator use the latest reported usage. The details panel totals only calls with distinct IDs tied to this reply. A tool loop can send the same prompt tokens more than once. The sum measures work performed, not context occupancy.
- Elapsed time runs from the observed send action through completion. Waiting for input measures detected pauses. Active time subtracts those pauses and still includes network and tool latency. Engine time comes from the provider. RC6 restores local browser timing and observed call rows after a reload when the reply and its final counts match. Backend multi-call data takes precedence. Existing replies cannot recover earlier calls that were never saved.
- Thinking and tool states require explicit activity signals. The waiting state detects supported question controls, including English multi-step question cards. Other layouts, background tabs or an early completion event can limit detection.
- To override the limit, open a completed saved reply, enter a token count under **Context limit** and select **Apply**. Clear the field and apply again to restore automatic detection. This preference is stored per model in the browser on this origin, shared by accounts using the same browser profile. It only changes the display.

**When the bar and Details differ.** With plugin mirroring enabled, the compact line can display the plugin’s own figures. Details uses reported usage and observed calls. A dash means the field was unavailable for that row. A plugin may show a reasoning count when Details has none, or display generation time while Details includes prompt processing in engine time. Set `mirrorPlugin` to `false` before building to use native figures in the bar.

## Browser metrics history

Open **Details** and use **Save metrics**. The default is seven days. Choose one, seven, 30 or 90 days, or Off. These settings apply to this browser profile and site. **Saved locally** confirms a completed write. **Restored locally** confirms a match after the current saved reply is read again. The offline demo disables metrics storage.

- IndexedDB uses the application path, chat ID and assistant message ID as the lookup key. Values contain numeric timing measurements, a visible-text marker and up to 128 numeric call rows. Call IDs are discarded. RC5 timing-only entries remain readable. Active time is calculated from elapsed time minus waiting time. No prompts, reply text, account credentials, model names or tool payloads are written to this store.
- All accounts on the same browser origin share this storage. A previously saved reply must still be available from the same WebUI instance for restoration. Keep the same browser profile, hostname and port. Clearing site data or closing the last private window can remove it. The timing preference and context overrides use localStorage.
- Off stops metrics reads and writes. Choose **Clear metrics history** and confirm to remove all saved metrics records for the site. This leaves the chats, engine reports and context preferences alone. Current live measurements may stay on screen until navigation. Deleted chats do not automatically clear local records.
- Expiry is checked on access. Old entries are pruned on later reads and writes while enabled. Shortening retention also prunes immediately. Lengthening retention only extends the period for new records. An inactive browser does not run scheduled cleanup.
- Timing starts with an observed send action. The bar cannot recreate timing for older replies, skipped events or other devices. Unavailable values stay hidden. Blocked browser storage leaves live metrics available. Setting `readSavedChat` to false prevents automatic restoration after a reload.

## Integration notes

For individual inference events, the bar recognizes explicit inference IDs, completion IDs and OpenAI-style chat completion IDs. Repeated reports for one ID merge. Unidentified frames do not increment the count. A server can optionally include an array at `usage.owui_calls` with a unique string `call_id` per call and numeric usage fields such as `prompt_tokens`, `completion_tokens`, `total_tokens`, `reasoning_tokens`, `prompt_ms` and `predicted_ms`. This is an optional extension for this project. No external relay is required to install the bar. Some hosts retain only the final usage object. In that case only calls seen live and saved on this browser can supplement the final report. The table is limited to 128 calls.

## Configure

Set per-model limits in `model-context.json` before building. The default empty object enables automatic detection. Use exact model IDs and positive integer token limits, for example `{"model-a": 65536, "model-b": 8192}`. Rebuild and refresh after a change. Everyone loading the frontend can read this map. Never put secrets in it. A browser override takes priority over the server map, followed by the optional default and then reported metadata. The limit affects the display only. An unknown limit hides the percentage.

For other settings edit the `options` block in metrics-bar.js. Leave the contextByModel marker unchanged for the Docker build.

| Option | Default | Effect |
| --- | --- | --- |
| `above` | false | Place the bar above the composer when true |
| `mirrorPlugin` | true | Prefer a recognized Token Usage & Cost Display status. Set false for individual native fields |
| `hideDuplicate` | true | Hide the latest matching status row and its dedicated toggle while the plugin copy is visible |
| `fields` | All eight | Remove names to hide native fields. Order stays fixed |
| `decimals` | 1 | Decimal places for native speed, time and percentage, from 0 to 3 |
| `model-context.json` | {} | Exact model IDs mapped to token limits |
| `defaultContext` | null | Optional override for all other models. Leave null for automatic detection |
| `readSavedChat` | true | Set false to skip the same-origin saved-chat request. Reloaded chats may then lack metrics |

Plugin mode displays the entire matching line unchanged except for a trailing debug label. The plugin controls its own formatting. It needs status updates enabled and at least two distinct recognized symbols. Native mode works independently. Earlier replies keep their metrics. The script restores hidden rows when switching chats or losing the pinned copy.

## What the numbers mean

- **↑ input, ↓ output, Σ total** use reported usage. Reasoning appears separately when provided. It is never added again to the total.
- **≈** marks live estimates from text snapshots, incremental chunks or a growing rendered reply, using about four characters per token. The estimate can be far off for code, other languages and hidden reasoning. Final speed uses the reported rate or generated tokens divided by engine generation time.
- **TTFT** measures a browser send gesture to the first observed text, including reasoning if streamed. It includes network delay and may be absent after reload or on the first turn of a new chat. Visible ≈ marks the first sampled visible text when no usable stream text arrived. The fallback requires two growing samples. The completed bar shows provider time only when reported.
- **Context** estimates the latest call’s total divided by the configured or reported token limit. It is not a measurement of remaining conversation space. Overrides take priority, followed by message parameters and usage metadata such as `num_ctx`, `n_ctx` and `context_length`. There is no guess based on model name. The indicator turns amber at 80% and red at 90%.

## Compatibility and limitations

| Scenario | Scope of verification |
| --- | --- |
| OpenAI-style usage, llama.cpp timings and Ollama counters | Synthetic unit tests |
| Saved chats, Socket.IO events, chat switching and late plugin status | Simulated page and API tests |
| Token Usage & Cost Display | Tested against the supplied status text and representative DOM structure |
| Docker Compose with Open WebUI and Strata | Tested in a self-hosted deployment with a configured model limit, saved chats, interactive tool calls and browser reload |
| Temporary chats, parallel models, tools without identifying metadata | Unsupported or incomplete |

The script expects a saved chat URL ending in `/c/<id>`, a known composer and compatible events. The first turn may only show final data. If the bar is missing, check the injected script in the page source, usage reporting and saved chat route. Live estimates require the page’s JavaScript context at document start. Changed frontend markup or a different socket format can prevent them. A missing percentage usually means the effective context limit was unavailable.

## Privacy

The script runs with page access. It observes incoming same-host Socket.IO messages and reads the active saved chat through the same-origin chat API using the browser session and, if present, the existing WebUI token. A saved-chat response can include the whole conversation. No analytics, third-party requests, persistent chat storage or outgoing socket messages are added. Review the source before installation. Report issues with synthetic data only.

## Browser smoke test

The optional test in tests/browser-check.py requires Python Playwright with Chromium installed. Run it with `python3 -B tests/browser-check.py`. Set CHROME_BIN if using an existing Chrome executable. A temporary loopback server and fresh browser profile load the script against synthetic events and a saved response, with isolated storage names. The page reloads twice and checks native IndexedDB save, restore and clear. No inference server or Strata relay is involved. The regular Node tests use an in-memory IndexedDB test double.

## Development

Run from the project root with Node.js 22+ and Python 3.10+. No dependency installation is required.

```sh
node --test tests/*.test.js
python3 -B -m unittest discover -s tests
node tests/build-demo.js
node --check docs/demo-runtime.js
```

Regenerate the demo after renderer changes. See [contributing and release checks](CONTRIBUTING.md) and [changes](CHANGELOG.md). This project is independent of Open WebUI and SmetDenis. Neither project’s source code is bundled.
