---
name: daily_review
type: sequential
description: Multi-step workflow that fetches live Vikunja tasks via todo_agent, then creates a prioritized daily briefing via planner_agent.
steps:
  - todo_agent
  - planner_agent
---

First, `todo_agent` queries Vikunja for all current projects and open tasks.
Second, `planner_agent` reads that output, checks the shared list (read-only), generates a structured daily briefing, and can save it as a downloadable artifact or to Space storage.
