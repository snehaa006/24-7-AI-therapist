# Submission folder

Index of the prompts, configs and AI chats behind this project. To run the app, see the [main README](../README.md).

## Prompts

| Prompt | Where |
|---|---|
| Conversation (`SYSTEM_PROMPT`) | [server/main.py](../server/main.py) |
| Has the person finished speaking? (`TURN_PROMPT`) | [server/main.py](../server/main.py) |
| Crisis or normal? (`CLASSIFY_PROMPT`), word lists and the fixed crisis script | [server/safety.py](../server/safety.py) |
| Suggest an action, read yes / later / no, did it help, write the exercise (`SUGGEST_PROMPT`, `DECIDE_PROMPT`, `HELPED_PROMPT`, `EXERCISE_PROMPT`) | [server/actions.py](../server/actions.py) |
| Session notes and returning greeting (`EXTRACT_PROMPT`, `GREETING_PROMPT`) | [server/memory.py](../server/memory.py) |

## Configs

| Config | Where |
|---|---|
| Models, providers, helpline numbers (no keys) | [server/.env.example](../server/.env.example) |
| Action types and scoring constants | [server/feedback.py](../server/feedback.py) |
| Frontend dev server and API proxy | [liquid-voice-orb/vite.config.js](../liquid-voice-orb/vite.config.js) |

## AI chats

The code was written with Claude Code. Each chat below matches the `Claude-Session` line in its commits.

| Chat | What was built in it |
|---|---|
| [1](https://claude.ai/code/cshk_01QYgh9DL7ijFk4HbbZG5qat7Jbu16ft6vgBfMTMj8o8rM) | Voice loop, turn-taking, natural voices |
| [2](https://claude.ai/code/cshk_01K9cmgJJYUgTyGfAajb2mvpMrGiSK2tLxf9Db6LGsh6wE) | Safety layer, memory |
| [3](https://claude.ai/code/cshk_01LTxDoiS5RqAvKwGDMMyrK9XzkUwGQ9RAgo2pZrmCeJqi) | Suggestions, guided exercises, reminders |
| [4](https://claude.ai/code/cshk_01QfcGBvafa5bbHrMmFdn8W35QVJHy7W5y6LeJQPemaeZg) | Learning what helps, first false-crisis fixes |
| [5](https://claude.ai/code/cshk_01Bt6663w4XUCxJriQhFqZGu9E3rXPd53ZnkF85CmquyB6) | Quotas, retired models, Whisper, voice fallbacks, remaining false-crisis fixes |
