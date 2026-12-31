# Contributing

Run the checks in README.md. Keep the script self-contained. Add a synthetic regression case for each new event format. Never include chat exports, tokens, screenshots with personal data, private hostnames or internal addresses.

## Before a public release

1. Record the exact WebUI release, browser and backend used. Test on a clean staging instance.
2. Check light and dark themes, a narrow screen, a long answer, stop, regenerate, chat switching and reload. Confirm the bar does not cover input controls.
3. Test both plugin modes. Check one duplicated line, one unrelated status and a code block containing the same text. Only the matching status should disappear.
4. Compare final counts with reported usage. Verify that missing limits hide context and that an override restores it.
5. Verify the server image in staging and roll back. Update the compatibility table only for combinations actually tested.
6. Review the release contents, confirm license and attribution, and publish the ZIP.

## Possible upstream contribution

Propose an optional composer footer in Open WebUI using its current message state and lifecycle. Agree on behavior with maintainers before porting. Prefer direct state subscriptions over wrapping WebSocket or fetching a second copy of the chat. Keep the default UI unchanged unless the user opts in.
