# Git for this project

## 1. Install Git (one time)

1. Download **Git for Windows**: https://git-scm.com/download/win  
2. Run the installer. Safe defaults: leave **“Git from the command line and also from 3rd-party software”** selected.  
3. Close and reopen **Command Prompt** or **PowerShell** after installing.

Check it works:

```cmd
git --version
```

You should see something like `git version 2.x.x`.

## 2. Turn this folder into a repo (one time)

Open **Command Prompt** and run:

```cmd
cd /d "C:\Users\danie\OneDrive\Documents\flat-rate-tracker"
git init
git add .
git commit -m "Initial commit: flat rate tracker"
```

That creates a hidden `.git` folder and saves a snapshot of every tracked file.

## 3. Daily use (after you change the app)

| Goal | Commands |
|------|----------|
| See what changed | `git status` |
| Save a snapshot (commit) | `git add .` then `git commit -m "Short note what you did"` |
| See past commits | `git log --oneline` |

**Typical loop when tweaking:**

```cmd
cd /d "C:\Users\danie\OneDrive\Documents\flat-rate-tracker"
git status
git add .
git commit -m "Fix pay period colors"
```

Use a message that reminds **you** what changed.

## 4. Optional: backup on GitHub

1. Create a free account at https://github.com and a **new empty repository** (no README).  
2. GitHub will show commands; the usual ones are:

```cmd
cd /d "C:\Users\danie\OneDrive\Documents\flat-rate-tracker"
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO_NAME.git
git branch -M main
git push -u origin main
```

After that, `git push` uploads your commits so you don’t lose work if the PC dies.

## 5. What Git ignores here

See `.gitignore`: `node_modules`, `dist`, `src-tauri/target`, logs, etc. are **not** committed (too large or rebuildable). Your **source code** and config **are** committed.
