# Prompt versions

A prompt that lives in a handler's code changes only with a deploy. Put it in the app's `prompts` folder instead, and you can change it, compare versions and go back, without deploying the app.

```
my-app/
  ai-app.yaml
  handlers.py
  prompts/
    triage.md        # one prompt per file: NAME.md or NAME.txt
    reply.md
```

Read the active version in a handler:

=== "Python"

    ```python
    async def triage(req):
        prompt = await app.prompts.get("triage")         # a str, with .version and .sha
        return await app.models.chat.complete(req.json()["ticket"], system=prompt)
    ```

=== "JavaScript"

    ```javascript
    export async function triage(req) {
      const prompt = await app.prompts.get("triage");  // { text, version, sha }
      return app.models.chat.complete(req.json().ticket, { system: prompt.text });
    }
    ```

`app.prompts.get(name, version=N)` reads one version. A prompt that doesn't exist raises `LookupError` in Python, and an error in JavaScript.

## Versions

- **A deploy** adds a prompt file as a new version and makes it active, when its text differs from the file the last deploy had.
- **Admin** (the app's **Prompts** page) and `aiapp prompts` add a version from new text, and make any version active again: a rollback, or forward. A redeploy with the same file keeps what you set, so a change made in Admin isn't undone by the next deploy of the same code; a deploy with a changed file wins.
- Requests use the active version from the next call to `app.prompts.get`. Nothing restarts.
- Each model call records the prompt versions its request read (`prompts` in the audit record, such as `triage@3`), so an answer can be traced to its prompt.
- The server keeps the last 100 versions of each prompt, at most 64 KB each. Changes are in the audit log.

To use another folder, set `prompts: my-prompts` in `ai-app.yaml`.

## From the command line

```bash
aiapp prompts my-app                           # the prompts and their active versions
aiapp prompts my-app triage                    # the versions of one
aiapp prompts my-app triage --diff 2 3         # what changed
aiapp prompts my-app triage --set new.md --note "name the team"
aiapp prompts my-app triage --use 2            # roll back
```

To have the server write a better version from the app's eval cases, see [Prompt tuning](tuning.md).
