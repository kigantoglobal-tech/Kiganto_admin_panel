# Filling a connected Google Sheet

Some sheets of the team are connected to Kiganto OS. What you write in them is in the panel within a minute, usually sooner. You need nothing but the sheet.

## How to write a row

1. One row is one thing: one issue, one task, one daily update.
2. Fill the cells as the heading says. Where there is a small arrow, choose from the list.
3. Look at the last column, **panel_state**. It answers in a moment.

| It says | It means | What to do |
| --- | --- | --- |
| **Saved 28 Dec, 3:42 pm** | it is in the panel | nothing |
| **Not complete yet: summary is empty** | a cell that is needed is empty | fill it |
| **Waiting: brand_slug: no brand has this slug** | it names something the panel does not have yet | check the spelling. If it is right, wait: it is tried again by itself |
| **Not saved: severity: must be one of …** | a cell has a value the panel does not take | correct that cell |
| **Changed in the panel …** | somebody changed it in the panel, and the sheet was brought up to date | nothing |
| **Kept what the panel has for …** | you and somebody in the panel changed the same cell at the same time; theirs stayed | look at it, and type yours again if it is right |

## How to write things

- **A person** is their work address. **A brand** is its slug, for example `urban-threads`. **A department** is its code, for example `social_media`.
- **A date** is a normal date. For a time, write the date and the time.
- **Money** is in rupees, digits only: `35000`. The heading ends in `_inr`.
- **Nothing to say?** Leave the cell empty. Do not write "N/A" or "-".

## What you may do

- Sort, filter, colour, and add columns of your own. The panel leaves them alone.
- Copy a row to make a similar one. It becomes a new record.
- Delete a row. **The record in the panel stays.** To cancel something, change its status.

## What you must not do

- Do not change or delete the headings in the first row. The whole tab stops until they are back.
- Do not write in **panel_state**. The panel writes there.
- **Never write a password, a code, a bank, card, PAN or Aadhaar number** in any sheet. The panel refuses the row, but it still stands in the sheet: delete it there.
- Do not share the sheet with anybody without asking. Whoever can edit it can write in the panel.

## Client issues

Write the issue the moment the client raises it: the alert goes out at once. When you have answered, set **status** to `responded`; when it is solved, `resolved`. If you leave the times empty, the panel takes the time of now.

## Tasks

Set **status** as you go: `in_progress`, `submitted`. For `blocked` also fill **blocked_reason** and **blocked_needed_from** (the work address of whoever can help). A task is approved only after it was submitted.

## Daily updates

One row for each person and day. It is handed in once **completed**, **next_step** and either **blocker** or `true` in **no_blocker** are filled. Until then it is a draft and counts as not submitted.
