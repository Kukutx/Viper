# Getting started: let ChatGPT work on your computer

[English](GETTING_STARTED.md) | [简体中文](GETTING_STARTED.zh-CN.md)

This walk-through takes you from nothing to "I say a sentence in ChatGPT on the web, and it reads my project, changes files and runs the tests". With `devmate setup` it takes about five minutes. Every step says what you should see when it is done; if you see something else, stop there and go to [When you are stuck](#when-you-are-stuck).

Claude.ai is connected the same way; only the place where the address goes in step 3 is another. If all you want is Claude Code or Codex on the same computer to use DevMate, `devmate setup` adds DevMate to them as well: see the [README](../README.md#on-the-same-computer).

## What you need

- A computer with Windows, macOS or Linux that has your project on it.
- [Node.js](https://nodejs.org) 24 or newer. Git 2.41 or newer and ripgrep are needed too; `devmate setup` checks them and installs what is missing when you say yes.
- A ChatGPT or Claude account that can add a custom MCP connector. Which plans may change files and which may only read is theirs to decide: see [What your plan allows](../README.md#what-your-plan-allows).

## Step 1: install DevMate

One way in is enough. You can add others later; they share one runtime.

- **Command line:** download `devmate-cli-<version>.tgz` from [Releases](https://github.com/Kukutx/Viper/releases) and run `npm install -g ./devmate-cli-<version>.tgz`. Later releases come with `devmate update`.
- **With VS Code:** search for **DevMate** in the Extensions view and install it. VS Code brings the command line with it only for itself: for `devmate setup` in a terminal, install the command line too.

## Step 2: `devmate setup`

Open a terminal in the folder of your project and run:

```powershell
devmate setup
```

It asks as it goes, and every question has an answer in brackets that Enter takes:

1. **What DevMate needs:** Node.js, Git, ripgrep, and on Windows PowerShell 7 (models join two commands with `&&` by habit, which the Windows PowerShell 5.1 of the system does not know). What is missing it offers to install with your system's own installer (`winget`, `brew`, `apt-get` or `dnf`), and installs only if you say yes.
2. **The runtime:** it starts it in the background, or finds it running.
3. **A folder to work in:** the one you are in is shared, read and write. Run in your home folder, it asks which one. A model reaches only the folders you share; to share one read-only, add `--read-only`.
4. **How ChatGPT and Claude.ai reach your computer:** a quick tunnel unless you choose another way (see the table below). A quick tunnel needs Cloudflare's small program `cloudflared`, which it offers to install.
5. **The runtime again, with that way in, and a check:** it waits until a real MCP client gets through the way in to this runtime, end to end (usually under a minute).
6. **The address:** it is put into your clipboard and not shown, with where it goes in ChatGPT and Claude.ai (step 3 here).
7. **The browser and the coding agents, if you want:** it asks whether Chrome and Edge may reach DevMate, and adds DevMate to Claude Code, Codex and Claude Desktop where they are installed.

You should see lines like these, ending with `DevMate is set up.`:

```
[ ok ] Git: C:\Program Files\Git\cmd\git.exe
[done] Started the runtime (port 8788).
[done] Shared "MyApp" (write): C:\Projects\MyApp
[done] Clients in the cloud reach DevMate by Cloudflare quick tunnel.
[done] The address https://<a name>.trycloudflare.com/mcp/<key> reaches this computer, checked end to end.
[done] The address is in your clipboard (it is not shown here: whoever has it works on this computer as you). Paste it only into your own client.
```

A line that says `[FAIL]` says why. Fix that and run `devmate setup` again: what is done already is skipped (`[skip]`), and it goes on where it stopped. `devmate doctor` checks everything at any time.

| Your situation | Which way in | What it is like |
| --- | --- | --- |
| Trying it out | Quick tunnel | Nothing to sign up for. The address stays across restarts and updates of DevMate. **It is new after a restart of the computer or a stop of DevMate**, and has to be added to ChatGPT again then |
| ChatGPT only, with an account that can sign in to the OpenAI Platform | OpenAI's tunnel | The tunnel id never changes and no third party is in between. Only the ChatGPT of the account that made the tunnel can use it |
| For good, with a domain of your own | Cloudflare tunnel | The address never changes, and sign-in can be required. The domain's DNS has to be managed by Cloudflare |
| For good, with a server of your own | Your own relay | The address stays, and nothing of a third party is in between. DevMate sets the server up over SSH |

The ways other than the quick tunnel are described in the [README, under "Connecting a client"](../README.md#chatgpt-on-the-web-and-claudeai). `devmate setup --connection relay --relay root@203.0.113.7 --domain devmate.example.com`, for example, sets up a relay; without `--connection` it asks.

**In a script**, `devmate setup --yes` asks nothing: what you do not give as an option is left as it is, nothing is installed without `--install`, and the browser and the clients are registered only with `--chrome` and `--clients detected`. `devmate help` lists every option.

## Step 3: hand the address to ChatGPT

The address is in your clipboard after `devmate setup`. Later, these three give the same one:

- The command line: `devmate mcp-url`.
- VS Code: click **DevMate** in the status bar and choose **Copy MCP URL**.
- The browser extension: click the DevMate icon, then **Copy the MCP address**.

> **Treat this address like a password.** A quick tunnel has no sign-in: the key at the end of the address is the only lock. Whoever has the whole address can read and change the projects you share and run commands on your computer. Paste it into your own ChatGPT or Claude and nowhere else: not into a chat, a screenshot or a ticket. The address `devmate doctor` and `devmate setup` show has no key in it and is safe to paste.

**Add it in ChatGPT.** This is the page as it was in November 2026. The words on the buttons differ with the language and change over time; the places and the order are the same:

1. Open `chatgpt.com/plugins`.
2. Choose to add one, then "Add a custom MCP server".
3. Name it `DevMate`.
4. Paste the address as the server's URL. (With OpenAI's tunnel: choose the connection type "Tunnel" and paste the tunnel ID.)
5. For authentication choose "No authentication". (With sign-in required on your route, choose OAuth: see the README.)
6. Tick the box that says you understand the risk.
7. Create the plugin, then connect it.

When it is connected, ChatGPT lists the tools DevMate offers. If you do not want to be asked for every tool, set the plugin's authorization to allow all tools in its settings; left as it is, ChatGPT asks you before it changes something.

**Add it in Claude.ai:** Settings, Connectors, "Add custom connector", and paste the same address.

To see that it really connected: `devmate doctor`. The line `client` says which client connected last, and when.

## Step 4: the first conversation

Start a new conversation, make sure the DevMate plugin is switched on for it, and try these one at a time:

1. `Give me an overview of the project.` It calls `project_overview` and tells you the branch, what has changed, the stack and the scripts that can be run.
2. `Search the project for TODO and list the first ten.`
3. `Run the tests and tell me which ones fail.`
4. `Fix the first failing test and run them again.` Here it changes files. Every change can be taken back: tell it to "take back the last change", or open `devmate ui --open`, choose the project and look at **More → Changes**.
5. With DevMate's browser extension installed: `List the tabs my browser has open.`

A model sees the projects you share and no other folder. The commands it runs really run on your computer, as your own account.

## Step 5: when it wants another agent to do the work, you say yes

ChatGPT can hand a whole task to Codex or Claude Code on your computer. That runs on your account with them, so by default you are asked about every task first: ChatGPT says "the owner has to allow this task at their computer first", and the task waits. Nothing has run yet.

You answer at your computer:

- VS Code and Obsidian show a notification, whatever folder they have open, with **Run Once** and **Don't Run** on it (once on this computer, not in every window); or
- open the workbench with `devmate ui --open`. It opens on **Waiting for you**: what waits for you in every project, without choosing a project first. It shows the task word for word, which agent and model it goes to, and lets you allow this one, allow it and not be asked again while that agent is connected, or refuse.

Not to be asked every time: `devmate delegation allow`. To keep clients from handing tasks over at all: `devmate delegation off`. Both are run at your own computer only; a connected client cannot change them.

## Day to day

- **The runtime stays in the background.** Closing VS Code or the terminal does not stop it. To stop it: `devmate stop`.
- **Updating:** `devmate update` installs the newest command line and starts the runtime again with it; VS Code updates its extension from the Marketplace, and once the runtime that runs is older than the extension, VS Code starts it again on the new version by itself as soon as no agent and no command runs in it. `devmate doctor` says when one of them is behind the others, and how to bring it up.
- **After DevMate was updated or you restarted the runtime:** nothing to do, also with a quick tunnel: the tunnel keeps running across it, and so does its address.
- **After the computer was restarted, you signed out, or you stopped DevMate (`devmate stop`, Stop in an editor):** with a quick tunnel the address is another, and step 3 has to be done again (`devmate setup` puts the new one into the clipboard). (In November 2026 the address of a plugin in ChatGPT could not be edited: you make a new one and uninstall the old one, renaming the old one first where its name is in the way.) That is what a quick tunnel is. Not to do it again, take a way in whose address stays.
- **Another project:** run `devmate setup` in its folder, or `devmate project add <folder>`, or in VS Code **DevMate: Change Folder Sharing**. With more than one project shared, tell the model which one you mean.
- **To see what it did:** `devmate ui --open` opens the workbench.

## A new computer

Nothing has to be copied from the old computer: install DevMate on the new one and run `devmate setup` there. Do not copy the instance directory (`~/.devmate/runtime`) across: what is in it is that computer's (the paths of its projects, the credentials its clients and connectors were given, its permissions).

What comes along by itself:

- **ChatGPT and Claude.ai**, and what you set in them; only the address you gave them may change (below).
- **The VS Code extension** (from the Marketplace) and **the Obsidian plugin** (from Obsidian's own list, or copied into the vault), which each install like on the first computer.
- **Your projects**, wherever you put them: share them again on the new computer (`devmate setup` in each folder, or `devmate project add`).

What is made again on the new computer, and what to do with it:

| What | On the new computer | Then |
| --- | --- | --- |
| The way in for ChatGPT and Claude.ai | `devmate setup` (a quick tunnel, or the way you choose) | Give your clients the new address: step 3. A quick tunnel's address is always new |
| Your own relay | First stop DevMate on the old computer (`devmate stop`): one computer at a time holds the relay's port. Then `devmate relay setup user@host` (or `devmate setup --connection relay`) from the new computer. It needs SSH key login to the server from there: put the new computer's public key into `~/.ssh/authorized_keys` on the server first | The relay's address is a new one: give it to your clients. `devmate relay remove` is not needed: setting it up from the new computer takes the old one's place on the server |
| OpenAI's tunnel | `devmate connect openai-tunnel --tunnel-id <the same id>` and `devmate secret set CONTROL_PLANE_API_KEY` (the runtime key from platform.openai.com), then `devmate restart`; or `devmate setup --connection openai-tunnel --tunnel-id <the same id>`, which asks for the key and restarts | Nothing in ChatGPT: the tunnel id stays. Stop DevMate on the old computer, so that only one computer answers the tunnel |
| Claude Code, Codex, Claude Desktop on that computer | `devmate setup` adds them (or `devmate client add <client>`) | Start a new session of each. The old computer's credentials for them can be ended there: `devmate client revoke <client>` |
| The browser extension | `devmate chrome install`, then load the extension from the folder it names (chrome://extensions, Developer mode, Load unpacked) | |
| The DevMate Mesh | `devmate mesh setup`, in a terminal: it makes the sandbox repository, signs the Mesh's own Codex and Claude Code in where they are not, registers `codex@pc` and `claude@pc`, issues a connector's credential and prints it once with the connector's address, pairs your phone by a QR code, and last asks whether `claude@pc` may run a few sandbox tasks a day without asking you (only yes writes that rule) | Give the connector (Muse, for one) its new address and credential (`dmm_…`); revoke the old one on the old computer (`devmate mesh connector revoke <id>`) |
| The permission profile and delegation | `devmate access full` and `devmate delegation allow`, where you had them so | |

## Three things to know about safety

1. **The address is the key.** Without sign-in, whoever reaches the address is you.
2. **Write access means commands on your computer.** DevMate is not a sandbox. Share read-only with a client you do not fully trust.
3. **The default profile is "guarded":** sharing a folder, reading credential files such as `.env` and answering an agent's questions are done by you, at your computer. `devmate access full` hands them to the client that connects, and `devmate access guarded` takes them back at any time. With full access and no sign-in, keep the address to yourself with particular care.

The whole policy is in [SECURITY.md](../SECURITY.md).

## When you are stuck

Run `devmate doctor` first. It checks one thing after another and says under each problem, after `->`, what to do. `devmate setup` again does whatever is still missing.

| What you see | What to do |
| --- | --- |
| ChatGPT reports an error when connecting, or lists no tools | See whether `connection.public` is `[ ok ]` in `devmate doctor`. If not, the address does not reach you: wait some seconds and try again. If it stays so and you use a quick tunnel, ask for a new address: `devmate connect quick --new-address`, then `devmate restart` (in VS Code: **DevMate: New Quick Tunnel Address**), and give ChatGPT the new one (`devmate mcp-url`) |
| It worked yesterday and ChatGPT cannot connect today | A quick tunnel, and the computer was restarted or DevMate stopped since: the address is another (`devmate doctor` says since when it has stayed the same). Do step 3 again |
| ChatGPT can read and not change | Your plan allows custom connectors to read only, or the project is shared read-only: `devmate project list` shows `access` |
| The model says a folder is "shared by the owner on their own computer" | Share it yourself: open it in an editor that has DevMate, or run `devmate project add <folder>` |
| The model says "the owner has to allow this task at their computer first" | See step 5 |
| A command fails because `&&` is not a valid statement separator | The command ran in Windows PowerShell 5.1. Install PowerShell 7 (`devmate setup` offers it), then `devmate restart` |
| `DevMate … is still running, older than this command` | The runtime is the one from before the update: `devmate restart` |
| `devmate doctor` says the entries are not all the same version | It says which is behind and how to update it: `devmate update` for the command line, the Marketplace for VS Code, Obsidian's community plugins for the plugin |
| The browser extension cannot reach DevMate | `devmate start` first. If it still cannot, `devmate chrome` says whether the browser is registered and connected |

To report a problem, `devmate doctor --report` makes one text with credentials, paths, account names and addresses taken out. Read it once before you send it.

## The same steps by hand

What `devmate setup` does, as single commands: for a script that does one of them, or to see what happens.

```powershell
devmate doctor                          # what is missing, and the command that installs it
devmate start                           # the runtime in the background
devmate project add C:\Projects\MyApp   # share a folder (--read-only to let it be read only)
devmate connect quick                   # a quick tunnel (winget install Cloudflare.cloudflared, brew install cloudflared)
devmate restart                         # apply it
devmate doctor                          # [ ok ] connection.public: https://<a name>.trycloudflare.com/mcp/<key> reaches this runtime
devmate mcp-url                         # the address for your client
devmate chrome install                  # the browser
devmate client add claude-code          # or codex, claude-desktop
```

In VS Code: **DevMate: Start DevMate Runtime** shares the folder that is open, and **DevMate: Configure Connection** asks the same questions `devmate setup` asks about the way in and saves the answer with the same command.

More: the [README](../README.md) is the full reference, and [STATUS](STATUS.md) says plainly what has been tried and what has not.
