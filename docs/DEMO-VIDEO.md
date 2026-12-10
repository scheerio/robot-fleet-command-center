# Demo video: 2 minutes

A shot list for a screen recording of the console at 1440×900 (QuickTime: File → New Screen
Recording, or Cmd-Shift-5). Run `make dev` a few minutes beforehand so the floor is busy and
the KPIs have data, and set an operator name once so no prompt appears on camera. The
narration is a suggestion, about 130 words a minute.

| Time      | On screen                                                                                                     | Say                                                                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:15 | The whole console, robots moving. Hover a robot.                                                              | "This is a real-time operations console for a simulated fleet of 30 warehouse robots: tote AMRs and humanoids at a fictional Austin site. Every robot reports once a second over MQTT."                                |
| 0:15–0:30 | Click a robot. Panel opens with live values against alarm limits. Open **History**, move the crosshair.       | "Select one and you get its live telemetry next to its alarm limits, and its history from TimescaleDB."                                                                                                                |
| 0:30–0:55 | **Demo: inject fault → Blocked aisle**, zone B. Robots stop; STUCK alarms appear and group into an incident.  | "Let's break something. A dropped pallet blocks an aisle. Robots behind it stop, the alarm engine raises STUCK alarms, and because several robots hit the same problem in one zone, it groups them into one incident." |
| 0:55–1:10 | **Tasks** tab: the queue; a task gets reassigned. Open **Audit log**.                                         | "The dispatcher keeps work flowing around it. Every assignment is a version-checked write, so two operators can never double-assign a robot, and everything lands in the audit trail."                                 |
| 1:10–1:25 | Select a robot, **Pause**, then **Resume**; show the command's issued → accepted status.                      | "Commands go out over MQTT with acknowledgements and timeouts, in order per robot."                                                                                                                                    |
| 1:25–1:50 | **⏵ Replay** on the incident: the floor rewinds to 30 s before, robots ringed. Switch to 20×. Click a marker. | "And for the post-mortem: replay. The floor rewinds to just before the incident, with alarms and operator actions on the timeline. This is the same data, replayed from the database."                                 |
| 1:50–2:00 | **Back to live**. Open **How it works**.                                                                      | "Go, Python and React, with one set of JSON Schema contracts between them. Thanks for watching."                                                                                                                       |

## GIFs for the README

Three short loops (5–8 s each, 800 px wide) from the same recording: the live floor, the
blocked-aisle incident forming, and a replay at 20×. Convert with any screen-to-GIF tool and
save them in `docs/images/`.
