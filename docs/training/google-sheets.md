# Filling a connected Google Sheet

Some sheets of the team are connected to Kiganto OS. What you write in them is in the panel within a minute, usually sooner. You need nothing but the sheet. Its first tab, **Guide**, says which tab is for what; the second, **Headings**, explains every heading ([the same as a page](sheet-headings.generated.md)).

## How to write a row

1. One row is one thing: one issue, one task, one blocker.
2. Fill the cells as the heading says. Yellow headings are needed, blue ones may stay empty, grey ones are filled by the panel. Point at a heading and a note tells you what to write, with an example. Where there is a small arrow, choose from the list.
3. Look at the last column, **panel_state**. It answers in a moment.

| It says | It means | What to do |
| --- | --- | --- |
| **Saved 28 Dec, 3:42 pm** | it is in the panel | nothing |
| **Not complete yet: summary is empty** | a cell that is needed is empty | fill it |
| **Waiting: brand_slug: no brand has this slug** | it names something the panel does not have yet | check the spelling. If it is right, wait: it is tried again by itself |
| **Not saved: severity: must be one of …** | a cell has a value the panel does not take | correct that cell |
| **Changed in the panel …** | somebody changed it in the panel, and the sheet was brought up to date | nothing |
| **Not saved: the same as row 5 in every cell …** | the row stands there twice | take one of the two away, or change what is different |
| **Not saved: the cells of this row are those of row 3, but its hidden number did not move with them …** | cells were sorted, pasted or moved without the hidden last column | press Undo in Google Sheets. Do not type on in that row: it is not taken. To sort, click one cell, then **Data**, **Sort sheet** |
| **Not saved: row 2 is no longer in the sheet. Is this the same one, corrected? …** | the row was moved and changed, and the panel does not guess | whoever the sheet acts for answers in the panel, under Admin, Google Sheets: this one, or none of them |
| **Not saved: the panel has one already that looks the same …** | it may be the same payment or invoice | the same: answer in the panel |
| **Not saved: the panel may have this one already, but the person this sheet acts for may not see it now …** | the record was moved to another team | if it is another one, the Founder or the Business Head says so in the panel. If it is the same one, take the line out here |
| **Not saved: another connected sheet has one that says nearly the same …** | the sheet may be a copy of another one, and money would count twice | answer in the panel. If it is a copy, connect only one of the two |
| **Not saved: it was said to be a record that row 3 has by now …** | two lines were said to be the same payment | keep one of the two lines, or answer in the panel that it is another one |
| **Waiting: this very line stands in another connected sheet too …** | a line was copied, with its hidden number, into another sheet, and the two say different things | take it out of one of the two sheets |
| **… the panel has another one, which the person this sheet acts for may not open** | the work was moved in the panel, for example to a client whom you do not look after | nothing. Ask your Team Lead if it surprises you |
| **Kept what the panel has for …** | you and somebody in the panel changed the same cell at the same time; theirs stayed. Or the record was in the panel before your line | look at it, and type yours again if it is right |

## How to write things

- **A person** is their work address. **A brand** is its slug, for example `urban-threads`. **A department** is its code, for example `social_media`.
- **A date** is a normal date. For a time, write the date and the time. Only a time of day is written like `15:00`.
- **A website that two clients have:** client / website, for example `urban-threads / urbanthreads.example`.
- **Money** is in rupees, digits only: `35000`. The heading ends in `_inr`.
- **Nothing to say?** Leave the cell empty. Do not write "N/A" or "-".

## What you may do

- Sort, filter, colour, and add columns of your own. The panel leaves them alone.
- Cut a row and paste it somewhere else. It stays the same record.
- Copy a row to make a similar one, and change what is different. It becomes a new record.
- Delete a row. **The record in the panel stays.** To cancel something, change its status.

## What you must not do

- Do not change or delete the headings in the first row. The whole tab stops until they are back.
- Do not write in **panel_state**, and do not delete the last two columns. The panel writes there. (If they are gone it makes them again, and may ask which row is which.)
- **Never write a password, a code, a bank, card, PAN or Aadhaar number** in any sheet. The panel refuses the row, but it still stands in the sheet: delete it there.
- Do not share the sheet with anybody without asking. Whoever can open it reads every tab, and whoever can edit it writes in the panel.
- Do not add columns with fees or prices to the file of the team.
- Do not connect a copy of a sheet that is connected. The panel does not start it. Ask whoever connects the sheets.
- Do not type in a cell in the same second in which the panel writes into it: the panel's value may land over yours. Look at the cell again, and type it once more.

## Client issues

Write the issue the moment the client raises it: the alert goes out at once. When you have answered, set **status** to `responded`; when it is solved, `resolved`. If you leave the times empty, the panel takes the time of now.

## Tasks

Set **status** as you go: `in_progress`, `submitted`. For `blocked` also fill **blocked_reason** and **blocked_needed_from** (the work address of whoever can help). A task is approved only after it was submitted.

## Daily updates

Not in a sheet. Everybody writes their own in the panel, under **Daily update**: it takes a minute and counts as yours. A tab named `daily_updates` is not read. Who stands in for whom, somebody's role, their manager, the address they sign in with, and who leads a team or a branch are changed in the panel too.
