# Vis-Components Application Description

A feature-by-feature description of how the editor works, in plain language.
This is the source of truth for the code audit; if the implementation
disagrees, the doc wins.

---

## 1. What it is

Vis-components is a browser-based data visualization builder and
versioning system. The user uploads CSV data, selects variables to apply
to specific visual encodings (x position, y position, hue, etc.), and
the app builds the visualization piece-by-piece and renders it.
Customization happens in the relevant encoding; for example, axes are
customized in the position encoding, and color palettes are specified
(selected or overridden) in the hue encoding. Charts persist locally
along with the dataset they were authored against.

The app is designed so the chart type is **emergent from encodings**,
not chosen up-front. Map a field to `length` and you get bars; map
`x + y + connection` and you get a line chart; etc. This keeps the
modeling discipline tight (one mental model: "what does each field
represent in the visual"). For the "make me a bar chart" entry point,
the **Quickstart bar** offers one-click chart templates that drop
a random selection of variables into the encoding shelves that produce
the requested chart type. Quickstart is only a starting point — it does
not recommend the best visualization for the data set.

As part of this encodings-first philosophy, the tool follows some
default-resolution logic to produce a sensible figure from any given
combination of encodings. For example, two position encodings plus a
connection encoding could create a line chart or an area chart, but
since line charts are more common we render a line chart by default
with the option to toggle to area chart in the connection encoding
panel. Similarly, a multi-color bar chart could stack, group, or
overlay; we default to stacking and let the user toggle.

---

## 2. Data layer

### 2.1 Data upload
Users drop a CSV file anywhere on the editor, use the CSV upload
button under Data in the left menu bar, or **paste** delimited text
into the data tray. The tray header's "Paste or type data" button opens a
dialog with a text box; so does pressing Cmd/Ctrl+V anywhere on the
page that isn't a text field, when the clipboard holds tabular text
(a tab or a second line), with the clipboard text already in the box,
and so does the upload button's "Paste data…" (below) — one dialog,
mounted by the tray and opened through `pasteDataDialogAtom`.
The header's "Paste or type data" invitation shows
only while NO data set is loaded: once there is data in the tray the
user has plainly found their way in, and the strip keeps just Reshape,
Edit and Collapse/Expand. Dropping a file and the Cmd/Ctrl+V
paste keep working regardless.

**Dropping a file.** A CSV file dropped anywhere on the editor — the
chart, the sidebar, the data tray, the top bar — uploads exactly as the
upload button does (`components/useCsvFileDrop.ts`, spread on
`EditorLayout`'s root; `useHandleCsvUpload`): the Add-data prompt
(below) with a visual open, a new data set otherwise. While a file is
dragged over, a dashed overlay reading "Drop the CSV to upload" covers
the whole editor. Only drags carrying files count, so the editor's own
drags (field reorder, folders, palettes) pass through untouched; a drop
inside a dialog, any drop while a modal dialog is open, and a drop a
nested target already took are left alone. Only the first file is
read; anything but a `.csv` is refused with "Only CSV files can be
dropped." in the data tray's header, where any other refusal (too big,
unparseable) shows too, and a cost note goes to the notice modal
(below). A file dropped anywhere else in the app (the library, a
dialog) is swallowed by `RootLayout`'s guard, so the browser never
navigates away to it.

**The upload button** is a split button like the editor's Save
(`useSplitMenu`, the `menuStyles` classes): the main segment ("Upload
CSV…" with no data, "Upload data…" with data) opens the file picker;
the arrow ("More ways to add data") lists **Paste data…** ("Cells
copied from a spreadsheet, or comma- or tab-separated text.") and,
with or without a data set bound, **Pick from the data library…**
("Data you've stored in the data library."), which opens the same
picker as the version badge's "Add from the data library…" (§2.4) —
with no data set bound, a pick binds the visualization to the data set
picked. Escape or a click outside closes the menu.
The delimiter is auto-detected — a spreadsheet selection arrives
tab-separated, a CSV's contents comma-separated, a single column has
no delimiter at all — and the first row is the header, as with a
file. Under the text box the dialog previews the PARSED result live
as a small table — every column, numbers right-aligned, the first
six rows (with "first 6 shown" when
there are more), scrolling sideways when wide — or the parse
complaint, and refuses a paste with no data rows. With no
visual open it asks for a data set name (required; a name another
data set already carries only WARNS — see "Data set names" below) and
creates the data set on the spot; with
a visual open there is no name field — the parsed rows go to the
same Add-data prompt a dropped file reaches, which collects the name
on its "start a new visualization" branch. A pasted version carries
"Pasted data" where a file's version would carry its filename. Size
and cost gates below apply to pasted text byte-for-byte as they do
to a file.

When uploading INTO an
existing visual, they're asked: "Add as a new data version for this
visualization" ("Adds it to this visualization only. Other
visualizations that use <data set> don't change."), OR "Start a new
visualization". The new version is this visual's alone: every version
the add makes is `scoped` and joins only the open visual's own list of
versions (§2.4, "Each visual holds its own versions"), which then draws
the last of them — no other visual on the data set, a duplicate
included, sees it, and nothing published from another visual moves.
An upload that is an exact copy of an import the data set already
holds (same file name, same columns, identical rows, and nothing on the
chain to re-apply; `findIdenticalImport`) is **stored once**: nothing
is appended, that version joins this visual's list (when it isn't there
already) and is drawn, and the summary under the upload button says
"This file is already stored; it was added to this visualization
without storing it again." while that version is the one shown. Once
the prompt has closed, the other visualizations on the data set that
could take the file — stored or not — are offered it (§2.4, "New data
is offered to the other visualizations"). New datasets get their type-inferred fields and
become available across the workspace; field types can be adjusted by
the user as appropriate, and those adjustments are reflected in the
visual. New dataset versions are **additive** (`lib/datasetCompat.ts`):
a version must keep every column the dataset already has, with the
same inferred type, but it MAY bring net-new columns — those are
merged into the dataset's field list and become mappable like any
other field. Dropping a column or changing an existing column's type
is still rejected, and the upload dialog names the offending columns;
the net-new columns are reported separately as an informational note,
not as a blocker.

**A fresh file into changed data.** A reshape and a derived variable
are functions of the data; a hand edit is a patch on cells (§2.1,
§2.1b, §2.1c). The versions those changes made are judged and replayed
accordingly (`lib/versionReplay.ts`, `store/appendImportVersion.ts`).
The chain is the one of the version the visual DRAWS
(`currentDrawnVersionIdAtom`, which the dialog passes to
`previewImport` and the append reads alike), not the data set's
latest: each visual holds its own versions, so another visual's latest
says nothing about this one's chain. The upload is checked against the
columns of the IMPORT that chain descends from (follow `editedFrom` to
a version without one), not the drawn version's — so the original wide
file is never "incompatible" with its own reshaped or derived copy —
and, once appended as an imported version, every version of that chain
a reshape or a derived variable made is re-done over it in chain order,
one new version per step with the same stand-in file name and
`transform`, hand-edited versions skipped. Every version made joins the
visual's list in order and the visual draws the last replayed one, so
the chart snaps onto the fresh data with its columns intact, and the
raw upload sits one entry below it, downloadable as
imported. The dialog previews it ("Will re-apply: reshape (wide →
long), “Growth”."). A step the fresh data can't feed — a variable
reading a column a hand edit had added, a reshape over columns the
file lacks — is left out, named in the dialog ("Can't re-apply:
“Margin” (needs “Notes”).") and on the last version the replay made
(`transform.skipped`, tagged "couldn't re-apply" in the version list);
anything mapped to it follows the missing-field path, and the rest
still replay. A net-new column rides through the replay like any other
column (a melt drops it from the long table as it does any column in
neither list). A data set holding only imports has no steps: the
upload simply becomes the visual's new last entry.

Uploads are also checked for cost, in `lib/datasetLimits.ts`. A file
over 100 MB is REJECTED outright (the self-host server, which only
sees the JSON built from the file, caps that body at 512 MiB on its
own); one over 25 MB imports with a note that
charts may be slow. Separately, a data set over 50,000 rows, or with
any column holding over 5,000 distinct values, imports with an
advisory note suggesting the user pre-aggregate the data before
importing. These cost notes are advisory ONLY: the data is imported
whole, and the tool never bins, caps, or samples a column on the
user's behalf — a wide-open category axis is a legitimate thing to
ask for, and silently reducing it would misreport the data. Both
apply in browser-local and server mode alike, since the browser is
the real constraint.

Cost notes appear in a **centered modal that stays until the user
dismisses it** ("Got it"; Escape also closes, a backdrop click
deliberately does not). The notice is held in `uploadNoticeAtom` and
rendered from `RootLayout`, ABOVE the router outlet — not by the
upload control, because choosing "start a new visualization"
navigates, and a note owned by the sidebar was unmounted before it
could be read. A rejection (over 100 MB) is different: it blocks the
import, so it stays inline next to the control that triggered it.

**Download data.** The dataset summary under the upload button (name,
then "N rows · N fields · vX of Y") ends with a purple, underlined
"download data" link that hands the bound dataset back as a CSV
(`lib/downloadDataset.ts`), so a dataset that only survives inside a
visual can be edited and re-uploaded. It exports the RAW rows of the
version currently shown (the entry of its list the visual draws):
cells exactly as imported — "$1,234.56" stays "$1,234.56" — with no
cell conversion. A version a reshape or a derived variable made
(§2.1b, §2.1c) exports its stored rows, long or computed: those ARE
the data now; only an older visual's live reshape and derived columns
are left out, since they are per-visual and wouldn't survive a
re-upload.
Headers are the fields' CURRENT names; a renamed variable re-imports
through its `sourceNames` alias. Formula cells are neutralized in this
and every other CSV the app downloads (the library's Download, the data
table's Download CSV, the versions' "Export list of changes"): a header
or cell starting with "=", "+", "-", "@", a tab or a carriage return
goes out with a single quote in front ("=SUM(A1)" → "'=SUM(A1)"), so a
spreadsheet opens it as text, unless the upload would read the cell as
a number, a date or a blank ("-12", "-$5", "-12%" stay as they are and
re-import as numbers; `lib/csvDownload.ts`). An escaped cell re-imports
with its quote. An imported version downloads under
its own file name (`2024.csv`); a pasted one, and a version a hand
edit, a reshape or a derived variable made, under the dataset name
(slugified, `.csv`).

**Edit data (the tray's Edit dialog).** The tray header carries
**Edit** between Reshape and Collapse while a data set is loaded. It
opens a dialog with the version shown as a **grid of cells** — the
same RAW content "download data" produces (current field names,
cells as imported, no reshape / conversion / derived columns). The
grid has plain spreadsheet manners
(`drawer/EditDataGrid.tsx`, model in `lib/editGrid.ts`): click a cell
to select it, drag or Shift+click / Shift+arrows for a range, click a
row number or a column name for the whole row or column (its FIRST
cell is the active one, so typing or the arrows carry on from the top
of the column or the start of the row, and the view does not jump to
the far end); double-click,
Enter or simply typing edits a cell (Enter / Tab / arrows commit and
move, Escape cancels the edit — a second Escape closes the dialog);
Delete / Backspace blanks the selection; ⌘C / ⌘X / ⌘V move
tab-separated blocks to and from the clipboard, so a block copied
from a spreadsheet pastes straight in (a block pastes from the
selection's top-left corner and grows the table with new rows as
needed; a single value pastes into every selected cell); ⌘Z / ⇧⌘Z
undo and redo every change made in the dialog. A "+" past the last
column name adds a column (named "Column N" and selected, its name
box open to be typed over). A double-click on a column name opens it
for renaming in a bordered box like the Fields panel's (the dialog's
intro line says so: "Double-click a column name to rename it."):
Enter, Tab or a click elsewhere commits the name, trimmed; Escape
cancels; a blank or unchanged name keeps the old one. A name another
column already has is let into the grid but blocks the save ("Two
columns are named “Region”. Column names must be unique."). Undo takes
a rename back like any change, and the change summary lists it
("renamed: Sales → Revenue"). The save carries the rename to the
variable, as a rename in the Fields panel (§2.2) would — the column is
matched by which column it is, not by its name (see "Columns are
matched to fields" below). The blank line under the data adds a row:
its "+" in the row-number gutter lands on the first cell, a click in
one of its cells lands on that column. The right-click menu deletes
what is highlighted, and what it offers follows where the click
landed: a **cell** offers only "Delete value" / "Delete 6 values"
(the selected cells are blanked, as the Delete key does — the rows
and columns stay); a **row number** offers "Delete row" / "Delete 2
rows" and a **column name** "Delete column" / "Delete 2 columns".
Right-clicking outside the selection selects there first, and a row
number or a column name takes its row or column whole unless whole
rows / columns holding it are already selected — so a row or a column
is only ever deleted while it is highlighted end to end. From the
keyboard, Shift+Space takes the selection's rows whole and Ctrl+Space
its columns; Shift+F10 or the Menu key opens the menu under the focus
cell with the values, plus the rows / columns when the selection
takes them whole. The toolbar keeps Undo / Redo only.
Each column header has a filter icon ("Column filters", below) and a
sort control (⇅, then ▲ and ▼ in turn —
ascending first, never back to unsorted; Undo steps back to the order
as opened) that
reorders what is SHOWN only — the saved rows keep their import order,
so sorting to find a cell never reads as a change — and leaves the
view where it is: only moving the selection, or starting an edit,
scrolls the grid. A
column that writes its numbers a particular way — comma-grouped
"2,123,123", dollars "$1,234.56", accounting "(1,234)", percents
"14%" — keeps writing them that way: a number typed or pasted into it
is rewritten to match (`lib/cellFormat.ts`: "2222" → "2,222", "7" →
"$7.00", "5" → "5%"), with the column's decimal places or more when
more were typed (never fewer), while text and blanks are stored as
typed and a plain-number or text column enforces nothing. The
dialog refuses to save with a blank or duplicate column name, no
columns, no non-blank row, or filters that leave no row ("The filters
remove every row. Loosen a filter to keep some data."; `gridIssue`,
`lib/editGrid.ts`). Cells that differ from the data as the
dialog opened are outlined in the grid as in the table. Rows render
through a window, so a large data set opens instantly. Changing the
data never rewrites stored rows, and a hand edit is one of three
changes that land the same way — a reshape (§2.1b) and a derived
variable (§2.1c) are the others; all three go through
`store/commitDatasetVersion.ts`, which always **appends** a version to
the data set the visual is on, imported data included: the edited
rows, filename "Edited data", marked `editedFrom` the version shown
(`DatasetVersion.editedFrom`, optional and additive like
`keyAliases`; a hand-edited version records nothing else, where a
reshaped or derived one records its `transform`). The version is
`scoped` to the visual it was made in (§2.4): it joins the open
visual's list and is drawn, and every draft atom is left alone, so the
visualization simply continues on the edited data — encodings and
field overrides included — while every other visual on the data set, a
duplicate included, keeps drawing what it drew. No data set is created
and the editor stays bound to the one it was on, so the dialog has no
name box (a data set is renamed from its name in the summary under the
upload button, or from its name heading the Data tab's preview, "Data
set names" below): the line above the buttons reads "Saving adds a new version to
this visualization." and the button "Save new version". When the edit
dropped or added columns, the versions before it keep the columns they
had as their own list (`DatasetVersion.fields`, §2.4). Once the dialog
has closed after a save that made a hand-edited version, the other
visualizations on the data set that could take it are offered it
(§2.4, "New data is offered to the other visualizations"). A change
made in the library's Data tab (§2.4a) appends a version that joins NO
visual's list and is offered to nobody; a visual takes it up through
"Add from the data library" (§2.4). Data sets that a first change
forked off imported data in the past (a copy, named `<name> (edited)`
or `<name> (reshaped)` by default, whose v1 copied the version shown
and whose v2 was the change) keep working as ordinary data sets, and their
`Dataset.derivedFrom` still names their source (§2.4a); no change makes
such a copy now.

**Column filters.** A column's filter icon (hover label "Filter")
opens its filter (`drawer/ColumnFilterPopover.tsx`, "Filter <column>";
model in `lib/columnFilter.ts`) — the dialog's intro line reads "Use a
column’s filter icon to remove rows." A categorical or ordinal column
lists its categories over every row, each with its row count, all
checked — uncheck the ones to take out ("Select all" / "Deselect all";
a "Search" box past 8 categories; at most 300 listed, then "Showing the
first 300 of 1,204. Search to narrow the list."; an empty cell is
"(blank)") — stored as the categories taken OUT, so one that only turns
up in a later import stays. A quantitative or date column takes
comparisons under "Keep rows where the value is": >, ≥, <, ≤, =, ≠
against a number (written the column's way, as a typed cell is) or a
date (a calendar day), more through "+ Add condition", joined by one
AND / OR for the column; a condition with no value is ignored, and a
cell that isn't a number (or a date) fails every condition. Everything
applies as it is chosen (a typed number on Enter or when the box is
left), and whatever is still in the boxes applies when the popover
closes — its "apply" link, a click outside, Escape, or another column's
icon. A filtered column's icon is filled and colored. Filters only
decide which rows are SHOWN: a filtered-out row leaves the table but
not the data being edited, a row edited out of a filter leaves the
table there and then, and a row whose every cell is blank always shows
(a row just added can be typed into). The summary line counts what they
take out ("1 filter removes 12 rows", "2 filters remove 30 rows"). A
save with filters set stores them as a version of their own
(`useSaveEditedData`, `store/useEditDataset.ts`): the hand edits, if
any, are saved first over ALL the rows as the "Edited data" version
(so its changed cells stay outlined against the import), and on top of
it — or on the version shown, when only the filters changed — a version
named "Filtered data" (`FILTERED_DATA_FILENAME`) holding the rows the
filters keep, marked `editedFrom` the version it filtered and recording
the filters (`transform.filter`, by the columns' current names). Both
are `scoped` to the visual and join its list, and the visual draws the
filtered one. The editor's version list reads "… · Filtered data ·
filtered: “Region” without South, West" ("“Sales” ≥ $3,000 AND <
$5,000"; several columns joined by "; "; up to 8
categories named, then "and 3 more"; `describeVersionOrigin`). If the
edits save and the filters don't: "Your edits were saved, but the
filters were not. …". A filter is a function of the data, like a
reshape: a new file added as a version re-runs it in the replay above
(a filter on a column the file lacks is left out and named, "couldn't
re-apply", like any step the fresh data can't feed), and a version a
filter made is never offered to the other visualizations — after an
edit-plus-filter save only the hand-edited version is (§2.4, "New data
is offered to the other visualizations"). Opening the dialog on a
filtered version ("Loading the data…" while its rows load) shows the
rows it was filtered FROM with its filters set, so a filter can be
loosened or taken off and the rows it removed come back; the save is
then made from that source version. Taking every filter off with no
other change saves the full rows as "Unfiltered data" (the version list
adds "filters removed"; the summary reads "Filters removed · all 240
rows restored"); with a hand edit, the edited version simply holds
every row. When the source version no longer exists, the filtered rows
are edited as they are. The Data tab's preview (§2.4a) filters the same
way, its versions joining no visual's list.

Columns are matched to fields by `planEditedFields`
(`lib/datasetEdits.ts`). The grid knows which column is which: the save
passes each column's origin — the column it was when the dialog opened,
or none for one added there (`gridColumnOrigins`, `lib/editGrid.ts`) —
so a column keeps its field whatever it is called now, a column whose
name changed is a **rename**, and a deleted column plus an added one
are a drop and an add, never a rename. A rename renames the variable
exactly like the Fields-panel rename: the old name is appended to the
field's `sourceNames`, every version's own column list and stored
transform follow it (filters included), the open editor's atoms are
rewritten through `renameFieldAcrossEditorAtoms` when it holds the data
set, and every saved visual on the data set follows it, whichever
versions it holds. Renames apply one at a time in an order that keeps
names unique ("2024" → "2025", then "2023" → "2024"); a rename onto a
name that stays taken — a deleted column's, or two columns trading
names — isn't made, and that column is the field of the name it now
carries, with changed values. A header equal to the field's FORMER name
is that field (the rows carry the former key and remap at view time, as
for an upload). Without origins the match falls back to names: a header
equal to a field's current or former name is that field, the remaining
headers and fields pair up in order as renames, and what is left is an
added column (edited side) or a dropped one (field side). The Edit
dialog plans with `EDIT_PLAN_OPTIONS`
(`store/useEditDataset.ts`): a column deleted in the dialog leaves the
data set's field list — the new version simply doesn't have it, while
the versions before it keep it in their own column list (§2.4,
"Per-version columns") — and every matched field keeps its stored type
whatever the edited cells infer to, so a stray text cell doesn't retype
a column the other versions share (the type is changed under Fields).
A rename carries the encodings along; a dropped column strands the
encodings that used it.

Under the grid a live summary reads the parse complaint, "No changes
yet." (Save disabled), or `N rows · M columns · X cells changed · Y
rows added · Z rows removed · added/dropped/renamed: …`, followed by
the filters' count while filters are set (alone when only the filters
changed; see "Column filters"). Save is disabled until the text parses
and differs from the seed or the filters differ from those the dialog
opened with; the size gate applies as for a paste.

In the data table, every cell that differs from the chain's **base**
— follow `editedFrom` through hand-edited versions until one that
isn't: the most recent import, or the nearest version a reshape or a
derived variable made (it has a `transform`) — is outlined with a
dotted purple line (`.vc-edited-cell`, inset so it clears the cell
borders; `title` "Changed by hand"). Highlights therefore accumulate
across repeated hand edits and reset when a new version is
uploaded, reshaped or given a derived variable.
`alignEditedRows` (`lib/datasetEdits.ts`) pairs edited rows with base
rows: rows exactly equal to a base row (over the columns the base
has) anchor to it monotonically; the rows between two anchors pair by
best cell similarity when the gap is small (≤ 48 × 48), positionally
otherwise; a paired row outlines its differing cells, an edited row
with no partner (an added row) outlines every cell, base rows without
a partner count as removed (nothing to outline). A renamed column
compares under its current name (base rows go through
`resolveDatasetView`'s remap); an added column differs everywhere.
The base rows load lazily through `ensureVersionRowsLoadedAtom`
(`useEditedCells`); nothing is outlined until they arrive, and
nothing is outlined while an older visual's live reshape is applied
(melted rows are new rows — the table outlines by RAW row index,
sorting row indices rather than row copies so the mapping survives a
sort). The version popover tags hand-edited versions "· edited by
hand" (and reshaped / derived ones with what made them, §2.4).

**Data set names.** The id is a data set's identity; the name is a
label, and two data sets MAY share one. Every path that names a new
data set (the Add-data prompt's "start a new visualization" branch,
the Paste-data dialog) warns — amber, not blocking — when the name
another data set already carries (`nameCollides`: trimmed,
case-folded) is typed, so the user knows two entries will read alike;
the fresh-editor upload, which takes the filename with no prompt,
creates silently. The only refusal left is an upload whose hash
matches an existing same-named data set (a probable byte-identical
re-upload) that the store couldn't load to confirm — storing it would
be the very copy dedupe exists to prevent. (An upload whose name AND
whole content match an existing data set is reused without a question,
as before; the offer below covers every other copy.) The bound data set's name
in the summary line is a click-to-edit rename control (a pencil
appears on hover; `components/DatasetNameEditor.tsx`), and so is the
name heading the Data tab's preview (§2.4a), where the pencil always
shows beside the name (neither for a stock data set): Enter
or blur commits, Escape or an emptied box cancels (in the preview the
Escape stops at the box, so the dialog stays open), and a colliding
draft shows the same warning inline without blocking. The rename
writes the body through `mutateDatasetBodyAtom` with a refreshed
`contentHash`; the index derives from the loaded body, so the library
table and grid, the data-set filter, and the version badge show the
new name with no second write. There is no cascade — visuals bind by
id.

**A file the library already stores.** Before an upload, a dropped CSV
or a paste becomes a NEW data set, the app checks whether those exact
rows are already stored as a version of any data set, whatever that data
set is called and however many versions it has gained since
(`lib/storedCopy.ts`, `store/storedCopyOffer.ts`). If they are, nothing
is stored yet and a dialog, "Already in the data library", says so:
"This file is already in the data library as “survey-2025”." — with the
version named as the Data tab labels it when that data set holds several
("“survey-2025” (v1 · survey.csv)"), and "This data" for a paste. Three
buttons, left to right: **Don't upload** (like Escape or a click
outside) closes it and stores nothing; **Upload anyway** stores the
upload as a separate data set, as before; **Use that data set**, the
default that has the focus, binds the visualization to the stored data
set at the matching version, exactly as picking that version from the
data library does for an editor with no data (§2.4; a pending template
snaps onto it), and stores nothing. The first two are the Data tab's
labels for the same choices, in the same order (below). The dialog only
ever opens when a copy has been confirmed, so an ordinary upload still
asks nothing. It applies to the fresh editor's upload button, a CSV
dropped on the editor, the Paste data dialog, and the Add-data prompt's
"Start a new visualization" branch — there the prompt closes and the
dialog takes over BEFORE the open visualization is saved or the editor
wiped; Use that data set or Upload anyway then saves it and opens the
fresh editor, on the stored data set or on the new one, and Don't
upload leaves it open as it was. "Add as a new data version for this
visualization" is not part of this: it stores the file in the visual's
own data set, as above. A size or cost note for the upload waits until
the dialog has been answered.

- *What counts as the same file.* The same columns in the same order,
  the same number of rows, and every cell's text identical. Column types
  don't count (they are how the app reads a column), and neither does a
  column renamed in the app: stored rows keep the file's own headers, so
  the file still matches. Only imported versions are compared — an
  upload, a paste, a copy taken from the library; a version made by a
  hand edit, a reshape or a derived variable is never offered.
- *How it looks.* The library's rows are not in memory, so the check
  first narrows on what the index knows about each version (row count,
  columns, and the stored size where there is one), then reads the rows
  of at most three of the versions left (`STORED_COPY_LOAD_CAP`; rows
  already in memory don't count) and compares them cell for cell. A
  match on the index alone is never shown. A version that can't be read
  is passed over, so a failed read never blocks an upload: the file is
  then stored as it always was.
- *Which one is offered* when several match: a data set in the library
  before one in the Data trash (a trashed one is offered only when
  nothing in the library matches, the dialog says it "is in the trash",
  and using it restores it to the folder it came from); a version that
  was uploaded or pasted before one that is itself a copy taken from the
  library; then the oldest data set, and the earliest version in it.
- *The Data tab's Upload data set* (§2.4a) runs the same check against
  the data sets it lists. A file already stored is held back; once the
  other files have gone in, a dialog names where each one already is
  ("report.csv is already in the data library as “survey-2025”.") with
  two buttons, the editor dialog's first two: **Don't upload**, the
  default that has the focus (Escape and a click outside do the same; a
  line under the header then says it "is already in the library as
  “survey-2025”, so it wasn't uploaded again."), then **Upload anyway**,
  which stores the copies.

### 2.1b Reshape (wide → long, long → wide)
The tool wants long data (one observation per row), but users often
arrive with wide tables (one column per category — Monday, Tuesday,
…). A **"Reshape"** button in the data-table tray header (visible
whenever a dataset is loaded) shows/hides the reshape options panel
under Data in the left menu (expanding the Data section if
collapsed). The panel is a purple option box whose "Reshape"
subheader is a standard collapsible subsection (chevron; open by
default since the tray click should reveal the options). A
**Direction** toggle at its top picks the form: **Wide → long** (the
default, described first) or **Long → wide** (the inverse, further
down). What it holds is a **draft**: nothing changes
until **"Apply reshape"**, which melts the version shown and saves
the long table as a **new data version** (§2.4) — the same way a hand
edit (§2.1) or a derived variable (§2.1c) lands — then closes the
menu. **Cancel** (or the tray button again) closes it and drops the
draft; reopening starts a fresh draft from the stored state. The
lists hold the columns of the version shown:

- **ID columns** — checkboxes over every column; checked columns are
  kept as-is on every output row. Checking a column here withdraws it
  from Combine.
- **Combine** — checkboxes over the remaining (non-ID) columns; each
  checked column melts into one output row per input row. Columns
  checked in no list are left out of the reshaped table.
- **Combined variable name** (default `category`) — the new
  categorical column holding the melted columns' names — and **Value
  variable name** (default `value`) holding their cell values, both
  inside the Combine box. The boxes come prefilled with the defaults,
  and a blanked box falls back to its default (shown as the
  placeholder) rather than blocking the reshape. The value column's
  type is re-inferred from the melted cells; melt order follows
  column order, and empty cells melt to empty strings rather than
  being skipped.

**More than one pair — paired groups.** A right-aligned **"+ Add
another group"** link under the Combine box adds a second Combine
box ("Combine (group 2)") with its own checklist and its own pair of
name boxes (defaults `category 2` / `value 2`; the suffix counts up).
A column lives in one list only: checking it in any group withdraws
it from the other groups' lists, as an ID check withdraws it from
Combine. The groups melt **by position**: the first column of every
group lands on the same output row, the second on the next, and so
on — `sales_2023, cost_2023, sales_2024, cost_2024` with sales in
one group and cost in the other gives one row per year carrying both
values. A group shorter than the longest gets **blank cells** on the
rows past its last column, and the panel says so ("The groups differ
in size…"). The minted names of every group must differ from each
other and from the kept ID columns (`"year" is used by two groups.`).
A group with nothing checked mints nothing and is ignored; × on its
header removes it. Two unrelated groups of different sizes (people
and pets) are NOT what this is for — melt them all into one pair and
derive a "kind" column instead; pairing is for columns that belong
together. In the config the first group is the reshape's own
`meltFields` / `variableName` / `valueName` and the rest sit in
`extraGroups` (optional, additive, no storage bump).

A line under the boxes reads out what Apply would save (`2 rows × 3
columns → 4 rows × 3 columns.`); a half-configured draft (nothing to
combine, or a name colliding with a kept ID column or the other name
— surfaced as amber warnings) just leaves Apply disabled.

**Long → wide.** The Direction toggle's other setting swaps in the
inverse form — a pivot — for data that arrived long and wants a
column per category. Its lists hold the columns of the version
shown:

- **ID columns** — checkboxes over every column; rows that share the
  same ID cells become ONE output row (first-appearance order, ID
  cells from the first such row).
- **Split out** — checkboxes over the remaining columns; each
  distinct value of the checked column becomes a column of its own,
  in the order the values first appear. With two or more checked,
  their values together name the column ("2023 Q1"); a blank cell
  names its column "(blank)".
- **Fill with** — checkboxes over the remaining columns; the checked
  column's cells fill the new columns (blank where no row has that
  ID + split-out combination; each new column's type is re-inferred
  from its cells). With two or more checked, each new column is named
  by its value column too ("sales 2023", "cost 2023", "sales 2024",
  …) — the inverse of the paired groups above. Columns checked in no
  list are left out.

**More than one pair — groups.** A right-aligned **"+ Add another
group"** link adds a second Split out + Fill with pair ("Split out
(group 2)" / "Fill with (group 2)", × on its header removes it). The
groups share the ID columns: each group spreads its own split-out
values into its own columns, filled from its own value column(s), and
every group's new columns sit side by side on the same ID rows —
`day`/`sales` and `region`/`cost` give `monday, tuesday, north,
south`, which is what a paired-group melt (above) comes back out of.
A group with nothing checked in either list spreads nothing and is
ignored; a new column two groups both make is an amber warning
(`"monday" is made by two groups.`). Repeated rows are counted per
group ("… ID and split-out (group 2) cells"). In the config the first
group is the pivot's own `keyFields` / `valueFields` and the rest sit
in `extraGroups` (optional, additive). Two or more split-out columns
in ONE group are different: their values join into one column name
per combination (the cross product), where two groups give two
independent sets of columns.

A column lives in one list only, as in the wide → long form. Under
the lists the panel reads out the new columns ("New columns: 2023,
2024, 2025." — the first six, then "… and N more") and how many rows
repeat an earlier row's ID and split-out cells (the later row wins),
then the same counts line. A new column that takes a kept ID column's
name is an amber warning that disables Apply (`"2023" is already the
name of an ID column.`), as is a column that two different split-out
combinations both make. Apply saves the wide table exactly as the melt does
(below), with the pivot recorded in `DatasetVersion.transform.pivot`
instead (`lib/pivot.ts`, `pivotDataset`; the version list tags it
"reshaped (long → wide)", a replay names it "reshape (long → wide)"
and re-does it when the split-out and value columns are present).
The direction is a draft choice, not stored: each form keeps its own
draft, and the live melt an older visual carries seeds only the
wide → long form — applying a pivot from such a visual clears that
live melt, whose columns the pivoted version no longer has.

Where the version lands follows the one rule every change to the
data obeys (`store/commitDatasetVersion.ts`; §2.1, "Edit data"): Apply
**appends** the long table to the data set the visual is on, imported
data included, as a new version, filename "Reshaped data", marked
`editedFrom` the version shown with the reshape recorded in
`DatasetVersion.transform.reshape` — for the visual it was made in
only (§2.4): it joins that visual's list and is drawn, every draft atom
is left alone, and no other visual changes. There is no name box; the
panel says "Reshaping adds a new version to this visualization." A
reshape or pivot is never offered to the other visualizations (§2.4,
"New data is offered to the other visualizations"). The stored
wide rows are never rewritten: the versions before the reshape keep
the wide columns as their own list (`DatasetVersion.fields`, §2.4),
so they still preview as the wide table, and the version list is how
a reshape is undone — pick the wide version, or remove the reshaped
one from the visual's list. The melt itself is `lib/reshape.ts` (`meltDataset`), run
through `lib/materializeTransforms.ts` (`bakeTransforms`), which
keeps every original cell exactly as imported ("$1,234" stays
"$1,234") and writes only the new columns. A reshaped version is
plain rows, but the reshape is recorded: a fresh wide file uploaded as
a new version into the visual is checked against the wide import
and reshaped again onto a version of its own (§2.1, "A fresh file
into changed data").

**Older visuals.** Visuals saved before reshapes became data versions
carry the reshape as per-visual config (`Visual.reshapeConfig`),
applied where the dataset view is resolved (`currentDatasetViewAtom`)
so the tray, field list, shelves, renderers and embeds all see the
long shape. That path is kept as it was — such a visual keeps
rendering, and the tray button reads "Reshape ✓" in the accent color
while its live reshape applies — and the live config seeds the
panel's draft, so Apply saves it as a version and clears it. A live
reshape composes with live derived variables (§2.1c) in the natural
order, derive → reshape → derive: a variable the reshape USES
(checked as an ID or Combine column) is computed on the wide table
before the melt and then behaves like any other wide column, every
other one after the melt; the panel lists the variables that can run
wide, ƒ-marked after the data columns (each ƒ reopens that variable's
edit popup — `derivedReshapeStages.ts` decides who runs where, and a
checked variable's earlier dependencies run wide with it). Apply
folds them all into the version — the reshape under
`transform.reshape`, the variables under `transform.added` — and
clears what applied from the config; a variable that couldn't apply
(a broken reference) stays live, with its editor's warning.

### 2.1c Derived variables
Users can mint new columns computed from existing ones — no new
data, just a more chart-friendly form of what's already there. A
skinny **"+"** column at the far right of the data-table header
opens the create popup; because it renders after the data columns,
it always stays rightmost, including after the derived columns it
creates. The popup asks for a **Name** first (its placeholder — the
first free "Variable N", or the current name when editing — is what
a blanked box saves as), then one of three **functions**:

- **Math** — a freeform formula over `{Variable}` tokens, numeric
  constants, `+ − × ÷`, and parentheses with standard precedence,
  e.g. `{A} + {B} / {C}` or `({A} - {B}) * 100`. Every referenced
  variable must be numeric: a formula reaching a column that holds
  text is an **error** — the amber issue names the offending column,
  row, and value, and Save stays disabled — so a math variable can
  never be minted over non-numeric data. Blank cells are missing,
  not text: they come out blank, as does a division by zero.
  Numeric results are serialized with float noise trimmed
  (`0.1 + 0.2` reads `0.3`).
- **Combine text** — a template in the data-label grammar
  (`Some text: {Region}` / `{A} / {B}`): tokens naming a present
  column substitute that row's cell, unknown tokens stay literal so
  typos are visible.
- **If / else** — condition rules checked top to bottom, first
  match wins, with an "Otherwise" fallback. Each rule row is
  **structured**: a left value box, a comparator dropdown (`=` `≠`
  `>` `<` `≥` `≤`), a right value box, an arrow, and the output box.
  Either value box takes a variable, a number, plain text, or a
  formula (`{A} / {C}`) — plain text that isn't an expression
  (`West`, `North East`) is quoted automatically, so users never
  type quotes. When the left box is exactly one `{Variable}` token
  naming a categorical or ordinal column (effective type, overrides
  included), the comparator dropdown offers only `=` and `≠`
  (ordering a category makes no sense; a stale ordering comparator
  reads as `=`); a number / date variable, or any calculation
  (`{A} + {B}`), keeps all six and an open right box. With at most
  200 distinct levels, that same lone-category case makes the right
  box a **dropdown of the column's levels** (discovery order, blank
  "Choose a value…" first; a column with empty cells also lists
  "(blank)", stored as the empty text literal `""`) instead of a
  text box, so a level can't
  be misspelled. The dropdown shows only while the right value is
  empty or one of the levels; clicking a variable button while the
  dropdown is focused swaps a text box back in holding that token
  (variable-vs-variable comparisons), and a stored right value
  that's no longer a level keeps the text box. Comparison semantics: `==`/`!=` compare numerically
  when both sides read as numbers and as strings otherwise; ordering
  is numeric-only; blank cells never match — except the blank test,
  the empty text literal `""`: `{A} == ""` is true for a blank cell
  (or a formula that came out blank) and `{A} != ""` for a filled
  one, while `{A} != "West"` stays false for a blank A, since blank
  is no value at all rather than "a value that isn't West". Outputs — the per-rule
  value and the "Otherwise" fallback alike — are templates in the
  Combine-text grammar: tokens naming a present column substitute
  that row's cell (so "otherwise keep `{B}`" passes B through),
  unknown tokens stay literal, and plain text is just text. A
  half-filled row (one side blank, or an output with no comparison)
  is a row-level error that blocks Save. Storage is still the
  condition STRING (`DerivedRule.condition`, e.g.
  `({A} / {C}) >= 0.5` or `{Region} == "West"`), composed from the
  three boxes by `lib/derivedRuleForm.ts` and split back when
  editing; the expression grammar (with `AND` / `OR`) is unchanged
  underneath, so evaluation and `{Old}` → `{New}` renames are
  untouched. A stored condition that isn't a single comparison (an
  older rule combining comparisons with AND / OR) shows as the
  previous single free-text box, with a note, so nothing is lost.
  Unparseable rules never fire.

A row of **variable buttons** — one chip per column the variable may
reference, the same row for all three functions, between the
Function picker and the body — inserts a `{Variable}` token at the
cursor of the box that last had focus (the function's first box
before anything is focused), so users never type braces. A live
preview shows the first rows' referenced cells beside the computed
result. Save is disabled while the draft can't apply (name
collision, parse error, unknown variable, non-numeric column in a
Math formula — shown as amber text). The numeric check reads the
whole column, not the previewed rows. The popup is one fixed width
and height regardless of function.

Saving computes the column and stores it as a **new data version**
(§2.4) — the one rule every change to the data obeys
(`store/commitDatasetVersion.ts`, driven here by
`store/useMaterializeVersion.ts`): a version appended to the data set
the visual is on, imported data included, that only the visual it was
made in holds and draws (§2.1, "Edit data"; §2.4). The popup has no
name box; it says "Saving adds a new version to this visualization
with the new column; the version list takes you back." ("recomputed
column" when editing one). A derived variable is never offered to the
other visualizations (§2.4, "New data is offered to the other
visualizations"). The version's filename is "Derived data" and
`DatasetVersion.transform` records the definition (`added`,
`recomputed` or `removed`), so the version list can say what
happened (§2.4) and the column keeps its ƒ: `lib/versionTransforms.ts`
(`derivedVariablesOfVersion`) walks the version's ancestry
nearest-first for the variable that made each column, a recompute
shadowing an earlier definition and a removal ending the search;
`resolveDatasetView` marks those fields `derived` at view time
(`materializedDerivedAtom` is the editor's lookup), and the tray's
italic **ƒ** / the Fields panel's **ƒ** pill reopen that definition.
The computation runs through `lib/materializeTransforms.ts`
(`bakeTransforms`): Math sees the percent / dollar cell conversions
(§2.2) on a copy, and only the new column is written onto the stored
rows, every original cell kept as imported. The computed column is an
ordinary dataset column everywhere downstream — type overrides,
encoding dropdowns, tooltips, data labels, and the Fields panel's
inline rename (a rename reaches the stored definition and every older
version's own column list too, `renameFieldInVersions`, so the ƒ
survives it). Save is also refused when the definition computes
nothing (a reference the data doesn't have).

Editing a stored column (its ƒ) prefills the popup from the version
that made it, evaluates against the table minus that column (a
variable never reads its own), and saves a new version with the
column **recomputed in place** (`transform.recomputed`, same
position); a changed name is a variable rename the encodings and
sibling visuals follow, the old name kept in `sourceNames`. Columns
are frozen values — the trade for every version being plain,
inspectable rows: recomputing one does NOT recompute a later variable
that read it (it is just a column now). A new file uploaded as a
version into the visual gets the columns made again from their recorded
definitions (§2.1, "A fresh file into changed data"). Deleting the variable (in the edit popup, confirmed) drops the
column in a new version (`transform.removed`); anything mapped to it
falls back to the normal missing-field behavior.

**Older visuals.** Visuals saved before derived variables became
data versions carry them as per-visual config
(`Visual.derivedVariablesConfig`, `lib/derivedVariables.ts`), applied
as the LAST stage of the view chain — after the live reshape and the
cell conversions, so Math sees plain numeric strings and expressions
may reference reshape-minted columns — except for a variable the
live reshape uses, which runs on the wide table before the melt
(§2.1b). That path is kept as it was: such a visual keeps rendering,
its variables evaluate in list order (a later one may reference an
earlier one), the Fields panel renames them live, and a variable that
CAN'T apply — a name collision with a real column, a referenced
column that disappeared — is skipped with a warning in its editor,
never an error. Saving ANY variable from such a visual — new or
edited — bakes the whole live set, live reshape included, into the
version it saves and clears what applied from the config (a variable
that couldn't apply stays live, with its warning); deleting a live
variable only edits the config, since the stored data never had its
column.

### 2.2 Field types
Every field is tagged with one of: `quantitative` (numbers),
`categorical` (distinct labels), `temporal` (dates), `ordinal` (ranked
categories). Types are inferred from the first ~50 non-empty values.
Users override per-field in the Fields panel with a dropdown — useful
when a numeric column like a zip code should be treated as categorical.

**Formatted numeric cells** infer quantitative like plain numbers:
dollar / comma-grouped cells ("$1,234.56", "($900)", "1,234") and
percent cells ("14%", "-2.5 %"). The conversion is a VIEW-time
transform (`lib/dollarCells.ts`, `lib/percentCells.ts`), never a data
rewrite: in every effectively-quantitative column (inferred, or
overridden to quantitative) the cells become plain numeric strings —
"1234.56", and percents become fractions, "0.14" — so scales,
aggregators, and Math formulas all read numbers. The data tray keeps
showing the imported text. A converted column carries a format hint
("dollar" / "percent") that the render path folds in wherever a Format
box is still Auto — axis ticks, gradient / size legends, data labels
render as "$1,234.56" / "14%" — without writing any config, so the
sidebar keeps showing Auto and a user-picked spec always wins.
Overriding such a field back to categorical (or ordinal) restores the
original "$1,234.56" / "14%" labels everywhere.

For categorical/ordinal fields, users can also pin a custom level
order (up/down arrows, drag, reverse) instead of the smart-sort default,
or compute one with "Order by" — Alphabetical or another variable's
aggregate, optionally scoped to one level of a third variable ("in the
2023 level of year"), ascending or Decreasing.

"Order by" stays ONE-SHOT: it computes an order and pins it like any
manual reorder, and nothing re-derives it when the data changes. The
picker's settings are nonetheless remembered per field (saved with the
visual), so closing the field's chevron and reopening it shows what the
levels were ordered by and lets the user change one knob instead of
starting over. A hand reorder — arrows, drag, reverse, reset — drops the
memory back to "—", since the pinned order is no longer the computed
one, and a remembered choice that no longer resolves (the variable was
deleted or retyped, the scope level is gone from newer data) shows as
unset rather than as a dangling selection.

**Renaming a variable** — clicking a field's name in the Fields panel
(a pencil sits beside it) opens an inline editor; Enter/blur commits,
Escape cancels. Committing an EMPTIED box is clear-to-default: a renamed
variable reverts to its original uploaded column name (a full
rename-back, configs included — `originalFieldName` reads
`sourceNames[0]`, which stays the upload name forever because renames
only ever append to the list); a never-renamed variable just closes the
editor. A rename is a property of the DATASET: the field takes
the new name and remembers the old one in `Field.sourceNames`, and
every config surface that stores the field's name — encodings, color /
opacity slots, per-field maps, label / tooltip templates, reshape
membership — is rewritten in one shot (`lib/renameField.ts`), in the
open editor AND in every saved visual bound to the dataset. Stored rows
are NEVER rewritten: per-version rows keep their original column keys,
and `resolveDatasetView` remaps a former-name key to the current name
at view time. Later uploads match columns on the current name OR any
former name (see §2.4). A name colliding with another field's current
or former name is refused inline. With a reshape applied, the two
minted columns aren't renameable here (their names are edited in the
Reshape panel); renaming a melted wide column instead rewrites its
occurrences as CELL VALUES of the variable column (hue colors,
per-value overrides, facet settings, pinned orders).

**Reordering variables** — a field row in the Fields panel drags by its
⠿ handle; the drop gap is marked while the drag is on. (The data tray's
column headers don't drag; the table follows the Fields panel's order.)
Column order is a property of the VISUAL (`Visual.fieldOrder`,
`currentFieldOrderAtom`, `store/useReorderField.ts` →
`lib/reorderFields.ts`): a list of names applied as the LAST stage of
the view chain, after the reshape and the derived variables, so EVERY
column drags — a reshape's minted columns and live derived columns
included, reshape applied or not. A drop writes the whole order as
shown; a column the list doesn't name (one added later) keeps its place
after the ones it does, and a name no longer in the table is ignored.
Renaming a column renames it in the list. Other visuals on the same data
set keep their own order and the data set itself is not rewritten. The
Edit dialog's grid shows its columns in the visual's order too, but saves
them in the data set's stored order (`gridFromView` keeps each column's
data set position as its key; `gridToCsv` writes by key), so an edit
never carries one visual's arrangement into the shared data set. The
library's Data tab, which has no visual, shows the stored order.
The order is saved with the visual and covered by undo.

### 2.3 Visuals (save/load)
A "visual" is a named snapshot of: chart name, the dataset, its own
list of that data set's versions and the entry it draws
(`Visual.dataVersionIds` / `dataVersionId`, sparse; §2.4, "Each visual
holds its own versions"), field-type overrides, all
encoding-channel assignments, every channel config, label settings,
legend settings, data labels, annotations, and a thumbnail. Visuals
persist to localStorage with versioned migrations so older saves
remain backward-compatible. (Dataset ROWS are the exception — they
live in IndexedDB, not localStorage; see §14.)

**Undo / redo.** Every edit autosaves into the visual 800 ms after it
lands, so there is no "unsaved" state to discard; instead the editor
keeps an in-memory history of whole-draft snapshots. `⌘Z` / `Ctrl+Z`
steps back, `⇧⌘Z` / `Ctrl+Shift+Z` / `Ctrl+Y` forward, and the top
bar's Undo / Redo buttons (left of Publish) do the same and show
whether there is anything to step to. The history covers everything
the visual saves — name, encodings, type overrides, every channel
config, labels, legend, tooltip, data labels, level orders, annotations,
caption, data table, map, reshape, derived variables, the chosen theme,
the visual's list of data versions and the entry it draws — but NOT
the dataset binding (changing the data set resets the stack), or field
renames and the data set's own rows and columns (those live in the
data set, shared with sibling visuals, not in this draft). Adding data
— an upload, a pick from the data library into a visual that has data,
or a hand edit, reshape or derived variable — taking an entry off the
list, or drawing another entry each undoes as one step that puts back
the list and pick the visual had. Undoing an add leaves what it stored
behind: the versions an upload or a change appended stay in the data
set, on no visual's list (the Data tab still shows them, and the data
library picker offers them back). Accepting new data for OTHER
visualizations (§2.4, "New data is offered to the other
visualizations") changes those visuals, not this draft, and is not in
the stack. Changes landing
within 500 ms of each other merge into one step, so a slider drag or a
typed title undoes as a unit; the stack holds 100 steps, restarts when
a visual is opened or New is pressed, and does not survive a reload.
While a text field has focus `⌘Z` is left to the browser (it undoes the
typing in that field); click the chart, or use the buttons, to undo the
visual. An undo is an ordinary change to autosave, so the saved visual
always matches the screen. (`store/editorHistory.ts`; the draft
snapshot is the same 23 atoms `useSaveVisual` reads.)

**Autosave writes only a real change.** For a visual that already
exists, autosave compares the draft with what was last opened into the
editor or last SUCCESSFULLY saved (`savedDraftsAtom` /
`draftDiffersFromSaved` in `store/saveVisual.ts`; structural, leaving
out the row-owned `folderId` and `createdAtVersionId`). Opening a
visual writes nothing and leaves its "Saved …" time alone; the first
real change saves once; a change put back before the 800 ms debounce,
or undone back to the saved state, saves nothing. The record moves only
when a save lands: a save that fails leaves the draft reading as
unsaved, so the next change (even one that returns to that same draft)
saves it, and an edit undone while its save is still in flight is saved
once that save lands. A new, never-saved visual still saves on its
first change after a data set is bound. Leaving the editor
(another page, another visual, closing or reloading the tab) saves a
pending change at once instead of dropping it with the debounce
(`useAutoSave`: on the route change, on unmount and on `pagehide`); that
save keeps the old preview, which the library re-renders, and doesn't
republish — the next save made with the editor open does. In server mode
a save started as the tab closes may be cut off, and a new visual is
still created only by its debounce, so leaving within 800 ms of binding
its data creates nothing.

**Save status.** Beside the name, the top bar says when the open visual
was last saved: "Saving…" mid-save, otherwise "Saved by Nancy at
9:25 AM" (a time for a save today, "on Oct 14" for an earlier one). It
reads the stored visual, so it is right the moment a visual opens, not
only after this session saves. The saver's first name appears only when
the server identifies its users (below); otherwise, and for visuals
saved before that, it reads "Saved · 9:25 AM". Hovering shows the full
name and date. An unsaved draft shows nothing.

**Who's here, and who saved.** When the server knows who each request
is from, three things switch on; in browser-local mode and on a server
that identifies nobody none of them exist. The server learns identity one
of two ways (`server/src/identity.ts`): `VIS_AUTH_MODE=header`, where a
sign-in proxy in front of the standalone server names the person on every
request (`X-Forwarded-User` is the stable id, `X-Forwarded-Email` the
display name, `X-Forwarded-Preferred-Username` the fallback) and a request
without the id header gets a plain 401 (`GET /alive` excepted); or a host
that runs `createHandler` itself and passes an `identify` hook. There is
no sign-out in header mode — single sign-on would sign the person straight
back in — so the header's Log out button only appears when a host passes
`signOutUrl`.
- `/api/config` names the signed-in user (`{ id, name }`), and the boot
  probe installs it (`lib/currentUser.ts`).
- **Presence.** The header shows an initials circle ("JD", "NO") left of
  New visualization for everyone with the same visual open in an editor,
  you included and last; hover for the name, and past four the rest fold
  into "+N". Each editor tab heartbeats `PUT /api/presence/:tabId` every
  15 s and gets back who is there; the server keeps this in memory and
  forgets a tab after 45 s of silence or when it closes. A never-saved
  draft is private: it shows only you and sends nothing. Hidden on
  phones, where the header has no room. Presence is a heads-up only —
  two people editing one visual are still last-write-wins. A failed
  heartbeat keeps the last answer: once it is older than the server's
  45 s the others fade (hover: "may have left"), and after two minutes
  they drop. A 401 drops them at once and stops the heartbeat until a
  reload.
- **Sign-in lapsed.** Behind a sign-in proxy an expired session makes
  every `/api/` request answer 401 — saves, loads, heartbeats — and the
  app flips a one-way flag (`storage/signInLapsed.ts`, read from every
  adapter fetch and the heartbeat) that shows a banner beside the
  stale-build one: "Your sign-in has expired … Reload to sign in again",
  with a Reload button. A reload signs the person back in without a
  prompt; the editor draft is kept in localStorage.
- **`updatedBy`.** A save stamps the visual with its saver, and the
  server overwrites the client's claim with the requesting user. Only a
  write that CHANGES `updatedBy` is a save: a folder move or trash sends
  the stored saver back unchanged and keeps it, so moving Jane's chart
  doesn't credit you with her save. A duplicate is credited to whoever
  made it, and so is a create that names nobody (an API client or agent
  sends no `updatedBy`): the first write under a new id is always
  stamped with the requester. Someone else's save while you have the visual open shows up on
  your next load, not live.
- **Opening reads the latest copy.** In server mode, opening a visual in
  the editor first reads that one visual fresh (`GET /api/visuals/:id`,
  `refreshVisual` on the storage adapter) instead of trusting the list
  loaded when the session started, so a chart edited in another tab or
  by someone else since opens as it is now. The read writes nothing (it
  becomes the adapter's baseline for that item) and keeps the local
  preview, since the response carries none. It falls back silently to
  the in-memory copy when the read fails, when the server is older than
  the route (405) or no longer has the visual (404), and when this
  session holds an edit of it that hasn't reached the server yet (a
  failed save, which the next save retries). Browser-local mode has
  nothing fresher to read.

### 2.4 Dataset versions & cleanup
The editor header carries a **version badge** — the dataset name plus
`v2 of 3 · latest` — counting within THIS visual's own list of data
versions (below), not the data set's, and styled amber while the
visual draws an entry other than its last. Clicking it opens a popover
whose header names the dataset and the version in use right now, then
lists the visual's entries (`currentVisualVersionIdsAtom`), last-added
first. Each row LEADS with what the entry is, in bold — what made it
when anything did (`describeVersionOrigin`: "edited by hand",
"reshaped (wide → long)", "added “Trend”", a library copy's
"from “Budget”"), else its file name ("harvest-c.csv") — then, muted,
its position in THIS visual's list ("2 of 3"), "latest" on the last
entry, and its upload time: "2 of 3 · latest · Dec 2, 2026, 9:25 AM";
its note sits on its own line below. The header's line for the entry in
use reads the same way, the note last ("harvest-c.csv · 2 of 3 · latest
· Dec 2, 2026, 9:25 AM · <note>"). The number is secondary because it
counts within the visual's list, not the data set — 1 is the visual's
first entry, whatever its place in the data set, so two visuals on one
data set can number the same stored file differently (the chip keeps
its `v2 of 3` form). The labels come from `visualEntryLabelParts` /
`visualEntryName` (`lib/versionLabel.ts`):

- **Switching versions** — picking a row is the visual's pick
  (`previewVersionIdAtom`, saved as `Visual.dataVersionId`; null = its
  last entry), so the editor re-renders against that version's rows.
  The pick is SAVED with the visual: it autosaves and undoes like any
  edit, the visual reopens drawing it, and everything that asks which
  version a saved chart draws (publishing's "latest", thumbnails, the
  in-app embed, library rows) follows it. A "← Back to latest" link
  appears while an entry other than the last is drawn.
- **Notes** — each version takes a free-text note, added / edited
  inline in the popover; an emptied note is dropped. A note belongs to
  the data set's version, so it shows wherever that version is listed.
- **Removing a version** — a quiet "Remove" text link sits at the right
  of EVERY row, always visible (not revealed on hover), the drawn entry
  included, whenever the list holds more than one entry; the only entry
  has none (a removal never empties a visual's list; a visual holds
  nothing only when the versions on its list were deleted, §2.4b,
  rule 4). It takes the
  entry off THIS visual's list (`useRemoveDataVersionFromVisual`) and
  touches nothing else: the data set keeps the version, other visuals
  and duplicates holding it are unaffected, and it can be put back with
  "Add from the data library…". Removing the entry drawn is allowed:
  the visual then draws the last entry remaining in its list
  (`removeVisualVersionId`; the pick clears to "the last entry"). The
  confirm (`globalThis.confirm`) names entries as
  `“<bold row name>” (<position> of <count>)`, numbered as the list
  shows them before the removal (quotes inside the name nest as single
  quotes: `“from ‘Budget’” (2 of 3)`). It reads "Remove “harvest-c.csv”
  (2 of 3) from this visualization? Other visualizations are not
  affected, and the data stays in the data library."; for the drawn
  entry, "Remove “harvest-d.csv” (3 of 3) from this visualization? It
  is the version shown; the visualization will show “harvest-c.csv” (2
  of 3) instead. Other visualizations are not affected, and the data
  stays in the data library." Either adds "A published copy of this
  visualization is pinned to this version and stays published as it
  is." when a published embed instance of this visual
  (`embedInstancesAtom`, `publishedInstancesOf`) is pinned to that
  version — the pin stays valid, since the data is still stored (and a
  version a published copy is pinned to can't be deleted from the Data
  tab, §2.4a). A refused removal says "Couldn't remove “harvest-c.csv”
  (2 of 3) from this visualization." in the popover. Remove autosaves
  and undoes like any edit. There is
  no version rename (variables CAN be renamed — in the Fields panel,
  see §2.2).
- **Add from the data library…** — a footer link under the list (also
  on the upload button's menu as "Pick from the data library…", §2.1,
  with or without a data set bound) opens the picker
  (`AddFromDataLibraryModal`, titled "Add from the data library") in
  two parts. A pick in one part clears the other, so **Add** ("Use this
  data" while no data set is bound) acts on one; it stays disabled until
  something is picked, and isn't shown when neither part offers
  anything. Beside it, **Cancel** (**Close** while there is nothing to
  check and nothing is picked).
  - **This visualization's data** (only while a data set is bound): the
    versions of the bound data set this visual doesn't hold, newest
    first — entries it removed, edits made in the Data tab, data other
    visualizations added. Under the heading: "Data stored for “<name>”
    that this visualization doesn't hold: versions it removed, edits
    made in the data library, and data other visualizations added."
    Each is labelled as the version list labels it — what made it
    (`describeVersionOrigin`, a library copy's "from “<name>”"
    included), else its file name — with its date and note, and no
    version number (numbers count within a visual's list). Checked
    versions join the end of the list in data set order and the visual
    draws the last of them (`useAddDataVersionsToVisual`); nothing is
    copied or stored, and nothing is offered to other visualizations.
    Columns aren't re-checked: it is the same data set, and a version
    with other columns draws like switching to a reshaped version does.
    When nothing is left to add the part says "This visualization
    already holds all the data stored for “<name>”."
  - **The whole library**, under "Or take data from another data set.
    It is checked against this visualization's columns, like an
    uploaded file." (with no data set bound this part is the whole
    dialog: no heading, only "Pick a data set to make this visualization
    with."): a search box ("Search data sets", by name, ignoring case)
    over every data set the Data tab lists — its trash and the bound
    data set left out — drawn as the Data tab's rail draws them, a
    collapsible tree in a box that scrolls on its own so the outcome and
    the buttons stay in view (`LibraryDataTree`, `libraryPickerTree`,
    `components/LibraryDataPicker.tsx`). The user's data folders come
    first, nested and by name as in the rail (a folder whose parent is
    gone lists at the top), each with its subfolders and then its data
    sets, a data set made from another under its source; then the stock
    shelf, the last folder; then the data sets in no folder, under a
    "Not in a folder" row. Unlike the rail (§2.4a), which has the list
    beside it to filter, the picker gives them that collapsible row of
    their own. Folders with nothing to offer are left out. A folder row
    (the stock shelf and "Not in a folder" too) is one button that only
    opens and closes it: neither its chevron nor its name ever picks.
    The user's folders start open; "Not in a folder" and the stock shelf
    start open only when they offer eight data sets or fewer (data sets
    made from another counted), or when one is the only row at the
    tree's top level (no folders, no other group), whatever its size;
    data sets start closed. A search lists
    the matches flat in their folders (no data set nested under its
    source), every folder holding one open; its open / closed state is
    its own, started over at each keystroke, and clearing the search
    brings the tree back as it was left. The open / closed state is the
    dialog's own, never the Data tab's. One thing is picked at a time,
    and every pick is a row of the tree — no radio buttons, no version
    dropdown: clicking a data set's row picks its latest version; one
    with several versions (or data sets made from it) opens with its
    chevron, which picks nothing, to list its versions as rows, as the
    rail draws and labels them ("v2 · <what made it, else the file
    name> · <date> · latest"): new data at the top level, oldest first,
    and a version made from another one step in under it, to the rail's
    three levels (§2.4a, "Versions in the rail"; the same
    `versionTreeRows`). Clicking a version picks that one, wherever it
    sits in the tree.
    Only the row clicked is highlighted (a data set's row and its latest
    version's row pick the same version). "No data set matches “…”."
    answers an empty search, and "There are no other data sets in the
    data library." ("There are no data sets in the data library yet."
    with no data set bound) an empty library. Under the tree come the
    picked version's size, "120 rows × 4 columns · 3 versions"
    (`libraryPickFacts`), and what Add will do, stated before the user
    confirms (`planLibraryPick`, `lib/libraryImport.ts`;
    `store/addLibraryData.ts` carries it out):
    - **No data set bound** — "This visualization will use “<name>”."
      (", with the template's settings matched to its columns." while a
      template is pending). Add binds the editor to that data set itself
      — nothing is copied — as an upload into a fresh editor binds
      (`bindDatasetToDraft`, which snaps a pending template), drawing
      the version picked.
    - **A data set bound** — the version is taken in the way an uploaded
      file is (`appendImportVersion`): its view (current column names,
      its own columns, every row cut to them) is checked against the
      visual's columns by the upload rule, appended to the visual's OWN
      data set as an imported version under the source version's file
      name, `scoped`, recording where it came from
      (`DatasetVersion.importedFrom`: the source data set and version),
      and the visual's reshape and derived variables are re-applied over
      it (§2.1, "A fresh file into changed data"), the visual drawing
      the last version made. The outcome reads "Adds it to this
      visualization as a new data version: a copy of its rows, stored
      with “<bound>”. Other visualizations that use “<bound>” don't
      change.", with the upload dialog's notes for net-new columns,
      "Will re-apply: …" and "Can't re-apply: …". So taking another data
      set's version **stores a second copy of its rows inside the
      chart's own data set**, and that copy is independent of its
      source: editing, deleting or trashing the source changes nothing
      in it (its "from" label just goes once the source data set is no
      longer stored). `importedFrom` is bookkeeping — never published,
      repointed when the store cleanup collapses duplicate data sets, and
      kept by a bundle import only when the source data set came along.
    - **The same version again** — a second pick of a version the bound
      data set already holds a copy of stores nothing
      (`findLibraryCopy`): the copy joins the list and is drawn, or,
      when the visual already holds it or a version made from it, the
      newest of those is drawn. The outcome reads "Adds it to this
      visualization. A copy is already stored with “<bound>”, so nothing
      is stored again." ("This visualization already holds this data.
      Add shows it." when the visual holds it).
    - **Columns that don't fit** — "Can't add it to this visualization:
      <what differs>. Data added to a visualization must keep its columns
      and their types (new columns may be added). Start a new
      visualization with it instead.", and the main button becomes
      **Start a new visualization with it**: it saves the open visual and
      opens `/editor/new?datasetId=…` on the picked data (plus
      `&versionId=` unless it is the version a new visual draws anyway).
      For data that fits, the same action sits as a quiet link at the
      footer's left.

  Library data added to a visual that has data is offered to the other
  visualizations on its data set afterwards (below); a pick that bound
  an empty editor is not.
- **Export list of changes** — the popover's last link saves the
  visual's entries as a CSV (`lib/versionLog.ts`), in list order and
  numbered as listed, "Latest" on its last entry; a "Made from" source
  the data set stores but the list doesn't hold reads "not in this
  visualization", one no longer stored "deleted version".
- **Versions made from another** list with what made them after
  their filename (`describeVersionOrigin`, `lib/versionTransforms.ts`):
  a hand edit (§2.1) "Edited data · edited by hand", a reshape
  (§2.1b) "Reshaped data · reshaped (wide → long)" / "· reshaped
  (long → wide)", a derived
  variable (§2.1c) "Derived data · added “Trend”" / "· recomputed
  “Trend”" / "· removed “Trend”" — a reshape that folded an older
  visual's live variables in says both, and a version a replay made
  (§2.1) adds what it couldn't re-apply: "· couldn't re-apply
  “Margin”". An imported version copied from another data set (the
  picker's whole-library part, above) reads "· from “<its name>”"
  while that data set is still stored (trashed included) — here, in the
  picker, and in the Data tab's rail and preview version picker; only
  the exported list of changes reads it as any import.

Nothing in the editor deletes a stored version: Remove only edits the
visual's list. A stored version is deleted for good only from the Data
tab's preview (§2.4a, "Deleting stored versions"), and only when
nothing holds it — no live or trashed visual's list, not the editor's
open draft, no published embed instance pinned to it — and a data set
always keeps one; otherwise versions go only with their whole data
set, deleted for good from the Data tab's trash. A version made from a
deleted one keeps an `editedFrom` that dangles (the base of a
hand-edit chain may be gone): the table then outlines against the
nearest surviving ancestor, or nothing when none is left.

**Each visual holds its own versions.** Data is stored once, in the
data set (`Dataset.versions`), but each visual keeps its OWN list of
the versions it holds (`Visual.dataVersionIds`, oldest entry first)
and remembers which entry it draws (`Visual.dataVersionId`; absent, or
not an entry of the list = the last entry). THE rule is
`lib/visualDataVersions.ts` — `visualVersionIds` for the list,
`visualVersionId` for the version drawn — and the editor, publishing,
thumbnails, embeds and library rows all resolve through it; nothing
re-derives it. A visual's list is its own ids minus any the data set
no longer stores, and nothing else: when none of them is stored, the
visual holds nothing. A visual with no list — every visual saved before
lists existed, and one that never changed its data — holds every
version of its data set that is not `scoped`, and nothing when there is
none. There is no fallback to the unscoped versions or to the data
set's latest, which may be another visual's data. A visual that holds
nothing shows that its data is missing and can't be published as
"latest" (`visualHoldsNoData`; §2.4b, rule 4). `DatasetVersion.scoped` is set on every version
APPENDED from the app — an upload or a library copy, a hand edit, a
reshape, a derived variable, a Data-tab edit, a step re-done for an
accepted offer (below) — and absent on the versions a data set is
created with and on every version stored before this model, so older
visuals draw exactly what they drew and nothing another visual adds
ever reaches them. Adding data to a visual appends scoped versions and
puts their ids on that visual's list only (its no-list set made into a
real list first); removing takes an id off that visual's list only. So
no visual ever changes another on its own — only the user accepting
new data for it does (below): a duplicate copies the list and the
pick (`duplicateVisual`) and from then on goes its own way, which is
exactly the case this exists for — uploading a file into a copy with
"Add as a new data version" no longer changes the original, and
removing that version from the copy no longer removes it from both.
`Dataset.latestVersionId` is the most recently appended version, by
whichever visual appended it — not what any visual draws. In the
editor the list and pick are draft atoms (`currentDataVersionIdsAtom`,
raw, null = no list; `previewVersionIdAtom`, null = last entry), saved
with the visual, in the undo history and reset whenever a different
data set is bound; `currentVisualVersionIdsAtom` is the list as it
resolves and `currentDrawnVersionIdAtom` the version the editor draws.
Both saved fields are sparse, so no storage version bump. Programs and
API clients still append UNSCOPED versions: `lib/datasetFromRows.ts`
creates a data set's first version like any created data set, and a
version a client writes itself through the dataset routes
(`storage/datasetTriplet.ts`) carries no `scoped` and joins no list,
so every visual with no list of its own picks it up, as before, and no
visual with a list does.

**Two sessions changing one data set both keep their work.** Every
chart on a data set adds its versions to that one shared data set, so a
session whose copy in memory is older than the server's must never save
over it: the versions the other session added would be dropped, their
rows deleted, and that session's chart would quietly go back to drawing
an older version. In server mode a data set save is therefore
conditional. The server names each stored body with an entity tag
(`ETag` on `GET /api/datasets/<id>` and on every body `PUT`), and every
request that writes or deletes any part of a stored data set — the
version deletes that go first, the body, the version rows, the
metadata, the data set's own delete — names in `If-Match` the stored
body it was made from. A save from an older copy is refused whole with
412, and one that names no copy with 428, nothing written or deleted
(`server/src/routes.ts`, `storage/datasetTriplet.ts`,
`storage/httpAdapter.ts`). Every change to a stored data set goes
through `mutateDatasetBodyAtom`, which first asks the server whether
the data set moved on (a conditional read: a 304 when it has not, the
newer copy when it has) and makes the change on that — except while a
save of that data set is still on its way, or when the copy in memory
is a change not saved yet from a stored body this tab knows: then the
change is made on that copy, whose save names that body. If another
session's save still lands in the moment between that read and the
write, the save comes back refused and the change is made again on the
server's copy and saved again, up to three times in a row; the change
is in memory at once either way, and nobody is asked anything unless
those three fail, when a banner says the change is not saved and
offers Try again (`DatasetSaveBanner`). A change can therefore run
twice, so it works from the data set it is handed and gives a version
it adds the same id each time (`DatasetMutation`), and a version it
added is kept once (`applyDatasetChange`). The server, not the tab,
decides whether a version or a data set may be deleted: it refuses
(423) while a stored chart or a published copy uses it. The rules, where
each is enforced, the tests, and every path that reads or writes a data
set are in §2.4b. Browser-local mode has one writer per tab and does
none of this. Visuals went to content version 17 with this, with
nothing to migrate: it stops a tab still on the build before per-chart
versions from saving (it would drop a chart's version list) until it
reloads.

**New data is offered to the other visualizations.** New data in one
visual is that visual's alone, but the app then OFFERS it to the
others on the same data set, and nothing changes unless the user
checks one (`lib/dataOffer.ts`, `store/dataOffer.ts`,
`components/DataOfferModal.tsx`, mounted once by `EditorLayout`). Three
things trigger the offer, each once its own dialog has closed: a hand
edit saved in the editor's Edit dialog (§2.1; the hand-edited version
is offered, not a filtered version saved on top of it), a file added as
a new data version by upload or paste — stored, or an exact copy put
on the list without storing it again (the raw import is offered, not
the version a replay of this visual's reshape or derived variables made
over it) — and library data added by the picker to a visual that has
data (above). A reshape or pivot, a derived variable and a column
filter are functions of the data, made for one chart, and are never
offered; neither is a change made in the Data tab, an upload that
starts a new visualization or creates a data set, a pick that binds an
empty editor, or versions checked under "This visualization's data".
The family is every OTHER live, non-template visual bound to the same
data set, whichever version it draws (`dataOfferRows`); visuals on any
other data set — a data set forked from this one in the past included
— are never offered it, and neither is the visual the data was added
in. A visual is listed only when it can take the data
(`planDataOffer`). With `steps(v)` the functional transforms (reshape,
pivot, derived variable, filter) on the `editedFrom` chain from its
import to version v, hand edits skipped: the new data's own steps (none
for a file, those under the edited version for a hand edit) must be
where the steps of the version the visual draws start, compared by
content, not id (two visuals that made the same variable match); a new
file must be compatible with the import that chain descends from (the
additive upload rule); and a dry run of the visual's REMAINING steps
over the new data's columns must skip nothing (`planReplay`). A visual
already holding the new data, or drawing data made from it, is left
out. When no visual qualifies, nothing is shown.

The dialog, "Update other visualizations?", leads "2 other
visualizations use data from “<name>”. They stay as they are unless
you check them." ("1 other visualization uses data from “<name>”. It
stays as it is unless you check it."), then one unchecked checkbox row
per visual, by name: its name; its folder path ("Marketing / Q1", or
"Not in a folder") and which version it draws relative to the change —
"on the version you edited", "on the version this one showed before"
(after a file, when it draws what the open visual drew before the
add), else "on an earlier version" — or, for a visual that
DELIBERATELY picked an older entry (its saved `dataVersionId` names an
entry that is not the last of its list: the version badge's amber "v1
of 3"; `picksOlderEntry`), in place of that, "has picked an older
version · the new data is added, and it keeps showing
“harvest-a.csv” (1 of 3)", the entry named as its version list names
it (what made it, else its file name, then its place in THAT visual's
list as it will be once the new data — and any re-done steps — join
it, so the numbers match what its badge reads afterwards:
`visualEntryName`); "Will re-apply: reshape (wide → long), “Growth”." when
accepting re-does steps over the new data; and a line for each kind of
published link it has — "published · its next republish will show the
new data" for a link set to latest ("published · it keeps publishing
the version it shows" when the visual keeps an older pick, since a
latest link publishes what the visual draws), "published, pinned: the
published copy will not change" for a pinned one. A visual with no
pick, or a pick of its last entry, follows its newest data.
**Leave them as they are** (or Escape, or a click outside) closes
it with nothing changed; **Update checked**, disabled until a box is checked,
accepts for the checked visuals (`acceptDataOffer`). Each is planned
again against the data and the visuals as they are now (one that can
no longer take the data is skipped, untouched); its remaining steps are
re-done over the new data as scoped versions, `editedFrom` the
previous, with its type overrides feeding the cell conversions as when
it first saved them (visuals re-doing the same steps with the same
type overrides, duplicates say, share one set); and
the new data plus those versions join its list, the visual drawing the
last — with nothing to re-do, it simply gets the new version. A visual
that deliberately picked an older entry gets the same entries on its
list but KEEPS DRAWING the entry it picked: its `dataVersionId` stays
as it was (still an entry of its list), and nothing else about it
changes.
Accepting changes ONLY the visual's `dataVersionIds` / `dataVersionId`:
not `updatedAt` or `updatedBy` (like a folder move, it is not a save),
and never its embed instances — a link set to latest shows what the
visual draws at its next republish (the new data, unless it kept an
older pick), and a pinned published copy stays on its version. It is not in the editor's undo stack (§2.3), which holds the
open visual's draft only.

**Per-version columns.** `Dataset.fields` describes the LATEST
version, and every version without a list of its own shares it — the
invariant new uploads are checked against. A change that alters the
table's shape (a reshape, a derived variable added or removed, a hand
edit that drops or adds a column) gives every version before it the
list as it stood, in `DatasetVersion.fields` (`lib/versionFields.ts`,
`withNextFields`), so an older version still previews as its own
table; `resolveDatasetView` reads a version's own list first, and
the hand-edit outlines compare under it. A rename reaches those lists
(and the stored transforms) too, so an older version keeps answering
to the current name; after every change `normalizeVersionFields` makes
the data set's list its latest version's again, and a version carrying
its own list is never counted when orphan fields are pruned (below).

New-version uploads check column compatibility via **`diffFields`**
(`datasetCompat.ts`): every existing column must be present with the
same inferred type; net-new columns are additive. A renamed variable
matches on its current name OR any former name (`Field.sourceNames`),
current name first; when an upload carries both, the type-compatible
column wins the match and the other lands as an ordinary added column.
Rows are stored as uploaded — old-name keys included — and resolve to
the current name at view time.

**`pruneOrphanFields`** (`datasetCompat.ts`) runs when the Data tab
deletes stored versions (`withoutDatasetVersions`,
`lib/deleteDatasetVersions.ts`; §2.4a) and inside the one-shot store
cleanup below. It exists because
additive uploads merge net-new columns into the dataset's shared field
list, so removing the version that introduced a column would otherwise
leave that field orphaned in the Fields panel and the encoding
dropdowns. Column presence is judged by the union of row keys
across every remaining version that SHARES the list (one carrying its
own `fields` says nothing about it; a single row isn't authoritative —
the CSV parser omits trailing keys on short rows), a renamed field is
represented by its former names too (its rows still carry the old
keys), and pruning is skipped entirely when any counted version has
zero rows rather than risk dropping a live field.

Data sets are managed in the library's **Data tab** (§2.4a), so a data
set no visual uses is KEPT: emptying the Trash removes the visuals and
their embeds and leaves their data sets (`usePurgeVisuals`), and a data
set goes only when it is deleted from the Data tab. Empty trash's
confirmation names any data set only the purged visuals used and
offers, unchecked, to move it to the Data trash, never one another
visual uses (§14, "Trash"). `sweepOrphanDatasets`
(`lib/datasetSweep.ts`) survives only inside the one-shot below. `runDatasetStoreCleanup` is a
**marker-guarded one-shot** run from `main.tsx` — after a persisted
seed, before the ephemeral overlay, which it must never see: it
collapses
byte-identical duplicate datasets (repointing visuals and their version
lists, embeds, and the editor's dataset / version ids and list), deletes the orphan backlog that
accumulated before cascade-on-delete existed, and prunes historical
orphan fields. It runs once per browser per `CLEANUP_VERSION` (bump
the constant to re-run) and must never throw — a failure logs, skips
the marker so it retries next launch, and first paint proceeds.

### 2.4a The Data tab (data library)
The library's toggle is **Visuals | Templates | Data** (`?kind=`, absent =
Visuals; the old "All" is gone and `?kind=all` lands on Visuals). Data
swaps the page body for `DataLibrary` (`library/components/`): the data
sets themselves, so a visualization can be started from one without
finding a visual that happens to use it.

- **The list.** A table only, one line per data set: Name (with "Made
  from …" under a data set made from another), Created, Last edited (its
  newest version), Folder, Dimension and Size, each of the latest
  version. Every column sorts (`?sort=`, last edited first by default) and
  the search box filters by name. Size is the rows as CSV, approximately
  (`approxCsvBytes`, `lib/datasetMeta.ts`): derived with the rest of the
  metadata (`DatasetVersionMeta.byteSize`), and for data stored before
  that measured once from the latest version's rows and remembered on the
  device (`useDatasetSizes`).
- **The preview.** Clicking a data set opens it as a spreadsheet
  (`DataPreviewModal`) on its latest version; a version row in the rail
  opens it on that version. Which data set is open, and the version
  shown, are part of the URL (`?open=<data set id>`, plus
  `&version=<version id>` when a version was asked for or picked; absent
  = the latest), so the browser's Back from anything the window led to —
  a "Used by" card's visualization, New visualization — returns to the
  Data tab with the same window open on the same version. Opening,
  closing and picking a version REPLACE the
  history entry rather than add one: Back from the Data tab leaves it in
  one step and never reopens a window already closed. The one exception
  is the window's "Made from <name>" link, which leads from one data set
  to another and so ADDS an entry: Back returns to the window of the data
  set it was followed from, on the version that window showed, and Back
  again behaves as before. (The rail's rows — a data set, a version, a
  copy nested under its source — are ordinary opens and replace.) A data set still
  loading opens once the index has it; an id that names nothing, or a
  data set in the Data trash, shows the plain Data tab and is dropped
  from the URL; a version that no longer exists shows the latest. Only
  the Data tab reads the two (`validateSearch` drops them elsewhere), and
  unsaved edits in the grid are not kept across leaving.
  When the page ARRIVES on an open data set — Back or Forward, a reload,
  a pasted link, or the window's "Made from" link — the rail behind the
  window brings that data set's row into view (the version's row, when a
  version is the one marked): it opens whatever hides the row (the
  folders above it, the data set a copy sits under, the data set's own
  version list for a version row) and scrolls just far enough to show
  it, without animation; a row already in view moves nothing. What it
  opens stays open, like an expand the user made; nothing else in the
  rail changes. It waits for the row to exist (in server mode the data
  sets and folders arrive after the first paint) and does it once per
  arrival. A data set opened by a click on its row in the rail or the
  list, and a version picked in the window, never move the rail: the
  user is already looking there.
  The window has no title bar. Its own header,
  over a hairline that runs edge to edge, names the data set: the name
  renames it on a click (`DatasetNameEditor`, as in the editor's Data
  section, §2.1 "Data set names") — except a stock data set's, which is
  the app's and stays plain text — and the dialog's accessible name is
  the name alone. Beside it, muted, the version shown's facts: "1,204
  rows × 6 columns · 88 KB". Then the actions: **New visualization**, the one filled
  button; **More**, a quiet text button — brand-purple text, no fill
  (`TEXT_ACTION`, `VersionUsage.tsx`); and the close ×. Narrow, the
  header wraps: the name, facts and × on the first line, the actions on
  the next.
  **New visualization** is a split button in the app header's look. Its
  main part opens an empty editor with this data set loaded, at the
  version shown. The arrow beside it ("More ways to start") drops a menu
  with one item, **Combine with a template**, which opens the
  template picker (§2.5, "Starting from one") over the window. Picking a
  template brings up the same name and folder step the header's New from
  template… uses (same dialog, same order: template first, then name and
  folder), and **Start** opens a new visualization from the template
  with this data set at the version shown, under that name, in that
  folder, the template's settings matched to its columns at once. The
  folder starts at the root: the Data tab's folders are data folders,
  not the visuals'. The main part asks nothing.
  With no template to pick the item is unavailable: the whole item
  fades, as a disabled one does, and its second line reads "No templates
  yet. Save one from the editor's Save menu." It can still be reached by
  keyboard and is read aloud with that reason (`aria-disabled`, the
  reason tied to it); choosing it does nothing and leaves the menu open.
  Cancelling either dialog (Cancel, Escape, a click beside it) comes
  back to the window as it was, unsaved edits included, with focus on
  the arrow; cancelling the name and folder step does not reopen the
  picker (the header's doesn't either). While one of the two is up
  Escape closes that dialog only.
  **More** drops a menu in the split-button menus' look (`menuStyles`,
  `useSplitMenu`; Escape closes the menu, not the dialog): **Download CSV** (the
  version shown, named as "download data" names it, §2.1; disabled with
  "Still loading the data." until its rows have loaded, or "The data
  couldn't be loaded."), then, after a hairline, the destructive items
  in the danger color — **Delete this version…**,
  **Delete unused versions (3)…** or **Delete all but the latest…**
  ("Deleting stored versions", below) and **Move data set to trash**
  (the Data trash, below). An item that can't run now stays listed,
  disabled (`aria-disabled`, still focusable so its reason can be read),
  its title dimmed and the reason as a second line under it. An item
  that never applies isn't listed: no version deletes for a data set
  with one version. Renaming is not in the menu: the name itself is the
  rename control, with its pencil beside it.
  Under the header, in one row when any of them applies: **Version**, a
  picker of the data set's versions, newest first ("v2 · from “budget”
  · latest": number, what made it, `describeVersionOrigin`, else the
  file name, and "latest" last — `lib/versionLabel.ts`, as the rail and
  the library picker write a version), when it has more than one; and
  "Made from <name>" for a data set forked from another in the past, the
  name opening that one's preview. The window has no folder picker: a
  data set is filed from the Data tab (Move…, or a drag onto a folder).
  Then who uses the version shown
  (below), then the grid.
  The body is the Edit-data grid (§2.1) on the version shown, so it
  scrolls, sorts and filters, and a changed cell saves a new version of
  the data set as the editor's does, made `detached`
  (`commitDatasetVersion`): it joins no visualization's list, the
  editor's open visualization is left alone, and it is offered to
  nobody — a visual takes it up through "Add from the data library"
  (§2.4). The editing chrome waits for the first change
  (`quietUntilEdited`; the grid's own Undo / Redo row is off,
  `showHistory={false}`): there is no intro line above the grid, and the
  footer reads "Click a cell to edit. Edits are saved as a new version
  of this data set." beside **Close**. Once there is anything to undo or
  redo (a sort too), a filter has moved, or the summary reads the grid
  as changed or broken, the footer holds Undo / Redo, the change summary
  (§2.1; a parse complaint shows in a red box above it instead),
  **Close** and **Save new version** — and keeps them after everything
  is undone, while Redo has something to bring back.
  New visualization starts on the version shown: `/editor/new?datasetId=`,
  plus `&versionId=` when that version isn't the one a visual with no list
  of its own would draw (the data set's last version that isn't `scoped`).
  The editor's new-visual loader puts it on the draft's list and draws it;
  a version a list-less visual already holds is simply picked. The header's
  New visualization → with this data set passes the version the open visual
  draws the same way. Combine with a template adds `&templateId=`
  (and `&folderId=` / `&name=` from its name and folder step)
  to the same route: every one of these links is put together in one
  place (`lib/newVisualSearch.ts`), and a template is matched to the
  columns of the version the visual starts on, not to another version's.
- **Who uses a version.** Above the grid the preview shows who holds
  the version shown (`lib/versionUsage.ts`, read through
  `hooks/useVersionUsage.ts`; which versions a visual holds is
  `visualVersionIds`, never re-derived): "Used by" and a card per
  visualization holding it — the ones drawing it first, then by name —
  each the link that opens that visualization. A card is the visual's
  library thumbnail (`VisualThumbnail`: its captured preview scaled to
  fit on the visual's own background, else "No preview"; nothing is
  captured here) with its name beside it on one line, truncated. An
  unsaved draft in the editor that holds the version (the draft rule,
  below) is a card too, "An unsaved visualization in the editor", with
  the placeholder and no link; a saved visual's draft shows as that
  visual's card. Four cards show, kept to one line; past that
  "+3 more" opens the rest in place (they wrap) and then reads "Show
  fewer". Holders in the Trash add "(and 1 in the Trash)" after the
  cards. With no live holder it reads "Only a visualization in the Trash
  holds this version." ("Only 2 visualizations in the Trash hold this
  version.") or "Not used by any visualization." A quieter line names
  the visualizations that hold only the data set's OTHER versions:
  "Other versions are used by Q2 recap." — up to three names in full,
  past that the first two and "N more", each a link that opens it, with
  "an unsaved visualization in the editor" among them when an unsaved
  draft holds another version. Neither shows until the visuals list is
  authoritative (server mode fetches it): before then "no visualization
  holds it" would be a guess.
- **The editor's draft as a user.** The editor's draft atoms persist
  after the editor is left, so whether the draft uses a data set or holds
  a version depends on what it is a draft OF — one rule,
  `editorDraftUse` (`library/lib/editorDraftUse.ts`), read by version
  usage, the Data trash's use counts and Empty trash's offer (§14,
  "Trash"). An UNSAVED draft (no saved visual yet) with a data set bound
  uses that data set on its own and holds the versions on its list: an
  upload not yet saved is live work. The draft of a saved visual that
  still exists, live or in the Trash, adds nothing of its own — that
  visual already counts — except that its list may name versions the
  saved row doesn't yet, until the autosave lands, and the visual holds
  those too. A draft of a visual that no longer exists, or that is being
  purged, counts for nothing; purging it also starts the draft over, as
  New visualization does.
- **Deleting stored versions.** A version is HELD while it is on a live
  or a trashed visual's list (a visual with no list of its own holds what
  `visualVersionIds` gives it), on the editor's draft as the rule above
  counts it, or pinned by a published embed instance (matched by version
  id alone, so a link whose visual has since moved to other data still
  guards the version it was published with; a link set to latest is
  covered by its visual).
  Templates hold nothing. For a data set with more than one version, the
  preview's More menu offers **Delete this version…**, available only
  while nothing holds the version shown; unavailable, its reason is the
  item's second line — "Held by 2 visualizations.", "Held by 1
  visualization and 1 in the Trash.", "Held by 1 visualization in the
  Trash.", "Held by the unsaved visualization in the editor.", "A
  published copy is pinned to it." ("2 published copies are pinned to
  it."), or "Checking which visualizations hold it…" while the visuals
  list loads. Under it, the versions nothing holds at once: **Delete
  unused versions (3)…**, or **Delete all but the latest…** when nothing
  holds any version — a data set always keeps one (a whole data set goes
  through the Data trash, below). That item is left out when it would
  only repeat Delete this version (the one unheld version is the one
  shown), and listed disabled as "Delete unused versions…" with "Every
  version is in use." ("Checking which visualizations hold them…" while
  the visuals list loads). While a delete runs, both read "Deleting…".
  Each asks first, in a box under the header (amber, with Cancel and
  **Delete version** / **Delete 3 versions**; focus moves to its
  Cancel): "Delete this version for good? No visualization holds it.
  This can't be undone." ("Delete 3 versions for good? No visualization
  holds them. This can't be undone. The latest version stays."), plus "A
  version made from it (v4) loses its source." when a version that stays
  was made from one that goes (numbered in data set order, as the
  preview's version picker counts). A "this version" question lapses
  when the picker shows another version or something takes the version
  up. The guards are checked again when the delete runs, against the
  store as it is then (`useDeleteDatasetVersions`,
  `hooks/useDatasetActions.ts`): only versions nothing holds go, the data
  set keeps one, and nothing goes while the visuals list isn't
  authoritative. The delete waits for the store's answer
  (`mutateDatasetBodyAtom` with `{ stored: true }`). The box then gives
  way to the outcome, "Deleted 3 versions." or "Nothing was deleted:
  it's in use now." (this tab's own check refused); in server mode the
  server can refuse too, judging from every stored chart and published
  copy, including ones this tab never loaded (§2.4b, rule 3): then, in
  an amber box, "Nothing was deleted: a visualization or a published
  copy started using this version. Reload the page to see what uses it."
  ("… one of these versions …" for several; `inUseText`,
  `components/VersionUsage.tsx`), and the data set in memory is the
  stored one again; when the server cannot check what uses them (the
  data set's list of versions is not stored, and a visualization with
  no list of its own is on it; 424), "Nothing was deleted: the server
  could not check what uses this data set's versions right now. Reload
  the page and try again." in the same amber box. A delete whose body
  landed and whose last steps did not counts as deleted (the page's
  banner then says saving did not finish). A delete made in memory whose save did not land
  reads "The delete was not saved. Use Try again at the top of the
  page." in a red box (the page's `DatasetSaveBanner`, §2.4b, rule 6);
  one whose data set someone else deleted meanwhile reads "Nothing was
  deleted here: someone else deleted this data set." in an amber box;
  "Couldn't load this data set to delete from it. Check your connection
  and try again." in a red box when its rows can't be loaded. Focus
  moves to that line — not to the grid, which redraws for the version
  shown next and would take the first Escape — so one Escape closes the
  window. The data set is rewritten through
  `mutateDatasetBodyAtom` with `withoutDatasetVersions`
  (`lib/deleteDatasetVersions.ts`): the latest moves to the newest
  remaining version, the field list becomes that version's
  (`normalizeVersionFields`), columns only a deleted version carried are
  pruned (`pruneOrphanFields`, §2.4), and the save removes the versions'
  stored rows in both storage modes — in server mode with a `DELETE`
  per version BEFORE the body is replaced, so a refused one stops the
  save with nothing replaced. A version made from a deleted one
  keeps an `editedFrom` that dangles (§2.4).
- **Lineage.** A data set forked off imported data by a first change in
  the past records its source (`Dataset.derivedFrom`); one forked before
  that was recorded is matched by its first version, which is a copy of
  the source's (same file name, upload time and row count). No change
  makes such a copy now (§2.1, "Edit data"), and a Duplicate (below) is
  not marked as made from its original. `library/lib/dataLineage.ts`
  owns this.
- **Data folders.** The rail (`DataFolderTree`) replaces the visuals'
  folder tree while Data is selected. It holds folders the user names,
  nests and deletes (a deleted folder's contents move up a level), and
  under each the data sets filed there, drawn as lineage: a data set made
  from another sits under it when both are in the same folder. A data
  set row that opens (versions, or data sets made from it) reads bold
  brand purple, like a folder. Clicking a folder filters the list;
  clicking a data set in a folder, anywhere on its row, opens its
  preview; dragging a data set (from the list or the rail) onto a folder
  files it.
  The data sets in no folder list flat below the folders, with no header
  row of their own, in one block that stretches over the rail's leftover
  space. While the block lists any, its first line is a quiet caption,
  "Not in a folder" (small muted text, indented to the names): a line of
  text, not a row — no chevron, no hover of its own, not a control or a
  Tab stop, never the folders' bold brand purple. As in the visuals' tree
  (§14; the two share `library/components/UnfiledBlock.tsx`) the block
  tints on hover, with a faint dotted outline, and is ONE click target: a
  click anywhere in it, the caption and the empty part of a data set's
  row included, filters the list to the
  data sets in no folder (the page heading reads "Not in a folder";
  `?folder=unfiled`), and so does a click on the rail's own whitespace.
  There only a data set's name opens it — the name is sized to its text
  and underlines on hover, and the row takes no highlight of its own; a
  chevron only opens or closes its row, and a version row there follows
  the same rule: only its label opens that version. A row there still
  drags from anywhere on it, and the block is
  a drop target that takes a data set out of its folder, as a drop on
  "All data sets" does.
  Data folders live in the folders store with `kind: "data"` and keep
  their members in `datasetIds` — on the folder, so filing a data set
  never rewrites its rows — and are read through `dataFoldersAtom`;
  `foldersAtom` sees only the visuals' folders.
- **Stock Data Sets.** The data sets the stock examples are drawn from
  get a shelf of their own, the last folder in the rail, so they don't
  sit among the user's unfiled data. A data set is on it when a visual in the Stock
  Examples folder uses it (Trash included) or when the shipped examples
  brought it. The shelf is worked out on every read and never stored
  (`library/lib/stockDataFolder.ts`, `useDataFoldersView`), and like the
  visuals' stock shelf it is the app's: no rename, delete, subfolder or
  drop. A stock data set STAYS on the shelf — a bulk move or a drag skips
  it (Move then counts the rest: "Move 2…", and says beside it in muted
  text "1 stock data set stays on its shelf." / "2 stock data sets stay on
  their shelf."; when every checked data set is a stock one, Move is off
  with the same line) — so sorting one's own data never empties the shelf.
  The shelf's row carries the same eye as the visuals' stock shelf
  (§ "The shelf's eye", "Hide from All data sets" / "Show in All data
  sets"): closed, "All data sets" leaves the stock data sets out, while
  selecting the shelf still lists them. It is a setting of its own
  (`libraryStockDataHiddenAtom`), independent of the visuals' eye.
- **Versions in the rail.** A data set with more than one version lists
  them under it ("v1 · sales.csv", "v2 · edited by hand",
  "v3 · from “Survey 2025”" — the origin from `describeVersionOrigin`,
  else the file name), ahead of
  the data sets made from it. They are drawn as a tree by parent
  (`versionTreeRows`, `chartBuilder/lib/versionTree.ts`, shared with the
  editor's "Pick from the data library" tree, §2.4): new data — an
  upload, a paste, a pick from the data library — lists at the top
  level, oldest first, and a version made from another (a reshape, a
  derived variable, a filter, a hand edit: its `editedFrom`) sits one
  step in under the version it was made from, in stored order. So a
  file shows its reshape beneath it and the derived variable beneath
  that; a newer file shows the steps re-applied over it beneath itself;
  and two visualizations' separate changes to one file are sibling
  branches under it. The number in a label stays the version's place in
  the data set, so the numbers under one file need not be consecutive
  ("v1", "v2", "v3", "v8", then "v4" for the next file). A version row
  steps in by the rail's 16px a level for up to three levels
  (`VERSION_INDENT_CAP`); a longer chain stays in that third column, so
  its labels keep their room, and a label that still doesn't fit
  truncates. The nesting is also said, not only shown: a version row
  listed under another is DESCRIBED to a screen reader by the version it
  was made from — "made from v1 · survey-2025.csv", the parent written
  as its own row is, and the true parent even past the indent cap — so a
  nested row is heard as "v2 · reshaped, button, made from v1 ·
  survey-2025.csv". The note is a hidden element tied to the row's
  button with `aria-describedby`; the button's name stays its visible
  label, and a top-level row has no description. (The rows are plain
  buttons, not tree items, so there is no `aria-level`.) The same holds
  in the editor's "Pick from the data library" tree (§2.4). A version
  whose parent is gone (made from a deleted
  version, above) lists at the top level, in its stored place; so does
  one that names itself, and the first version of a loop in hand-edited
  or bundled data: every stored version has exactly one row. Version
  rows have no chevrons of their own; the data set's chevron opens and
  closes the whole list. A data set whose versions are all new data
  reads as it always did, one column. A version nothing holds (see "Deleting
  stored versions") reads fainter and ends " · unused" — once the visuals
  list is authoritative; before then none is marked. Clicking a version
  (in the unfiled block, its label) opens the preview on that version.
- **Checked rows.** The list has checkboxes (select-all, shift-click
  range) and the visuals' bulk bar: **Move…**, **Duplicate…**,
  **Download** and **Move to trash**; a checked row dragged onto a folder
  carries the selection. An action that skips some of the checked data
  sets counts the rest in its label and says beside it, in muted text on
  screen (never as hover text), how many stay (above, "Stock Data Sets";
  below, "The Data trash"). Duplicate copies the whole data set, history and
  all, under a new id and new version ids, named "… (copy)", into the
  folder picked (`duplicateDataset`, `hooks/useDatasetActions.ts`); the copy is
  created with every one of those versions, so none of them is `scoped`,
  and a visualization started from the copy holds them all — it
  takes stock data sets too, and the copy is the user's own, which is how
  a stock data set gets into a folder. Download saves each data set's
  latest version as CSV (one: the Save-as dialog; several: one file each).
- **Upload data set.** The button before the search box takes one or
  more CSV files and asks which of the user's data folders they go in
  (starting on the one being looked at; with no folders they go straight
  to "not in a folder"). The files become data sets with no visualization
  involved and the editor's draft untouched
  (`useUploadDatasetToLibrary`): the editor upload's size gate, parse,
  type inference and same-file check, with a line under the header per
  file saying where it went, any size or performance warning, or why it
  wasn't stored.
- **The Data trash.** Move to trash is offered only for a data set no
  visualization uses (the visuals' Trash counts, and so does the editor's
  draft when it is a user on its own — an unsaved draft with the data set
  bound; a saved visual's draft counts only as that visual, and a draft
  of a deleted visual not at all: "The editor's draft as a user", above);
  in a mixed selection the rest go, the button
  counts them ("Move 2 to trash"), and muted text beside it says how many
  stay: "1 of these is used by a visualization and will stay." ("3 of
  these are used by a visualization and will stay."). When none can go the button is
  disabled and says why beside it, in muted text: "Used by a
  visualization, so it can't go to the trash." (as Move… does with no
  data folder: "Make a folder with the + in the left menu first.").
  A trashed data set leaves the list and the rail and
  waits in the Data tab's own trash can (`DataTrashButton`), which
  restores it to the folder it was in (`Folder.trashedFrom`; no folder
  when that one is gone) and says where it went, or deletes it for good — the only place a
  whole data set's rows are removed (single versions go only through the
  preview's "Deleting stored versions", above). Delete forever and Empty
  trash (`useDeleteDatasetsForGood`, `hooks/useDatasetActions.ts`) send
  one delete per data set and wait for each answer; the buttons are
  disabled and Empty trash's reads "Deleting…" meanwhile. A trashed data
  set that a visualization this tab knows has come into use since (only
  an old tab could do that) is restored rather than deleted. A data set
  leaves the trash, and this tab's memory (`deleteDatasetsAtom`), only
  once the store has deleted it. One the store keeps stays in the trash,
  and an amber line at the top of the panel says why, one sentence per
  reason (`notDeletedText`, `components/DataTrashButton.tsx`): "“sales”
  was not deleted because a visualization or a published copy uses it."
  (the server judges from every stored chart, Trash included, and every
  published copy, so it may be one this tab never loaded; §2.4b, rule
  3), "… because it changed since this page was loaded. Reload the page
  and try again." (412 or 428), "… because this page could not check
  which copy of it is stored. Reload the page and try again." (428 when
  the page could not read the stored copies' tags, §2.4b, rule 1), "…
  because the server could not check what uses it. Reload the page and
  try again." (424: its list of versions is not stored, §2.4b, rule 3),
  or "… because the server could not be reached. Try again."; several read "“A” and “B” were not deleted
  because …". Empty trash then closes only when every data set went. The
  trash is a reserved data folder
  (`library/lib/dataTrash.ts`) that nothing shows, so trashing rewrites
  no rows either. The preview's More → **Move data set to trash** is the
  same move (`useMoveDatasetsToTrash`, the one test of "used",
  `datasetUseCounts`: every visualization bound to the data set counts,
  whatever versions its own list holds), and closes the preview once the
  data set has gone. While something uses it the item is disabled with
  its reason as the second line: "A visualization uses this data set."
  ("2 visualizations use this data set."), "A visualization in the Trash
  uses this data set." ("2 visualizations in the Trash use this data
  set."), or "The editor is using this data set." (an unsaved draft has
  it bound) — and "Checking which
  visualizations use it…" while the visuals list loads. The
  visuals' Trash can fill it too: Empty trash offers, unchecked, the data
  sets only the purged visualizations used, and moves a checked one
  through the bulk bar's Move to trash (`useMoveDatasetsToTrash`, which
  checks again that nothing uses it; §14, "Trash"); a single row's Delete
  forever names such a data set afterwards, with a **Move it to the Data
  trash** button that moves it the same way. Purging a visual
  never deletes a data set.

### 2.4b Data set safety rules
A data set is shared by every chart drawn from it, and each chart adds
its own versions to it (§2.4). One person's save can therefore remove
another person's data unless every write is checked. This section is
the list a data-safety review checks: each rule, where it is enforced,
what a refused request gets, and the tests that cover it; then every
path that reads or writes a data set; then what no rule covers yet.
Each rule is enforced in one place: on the server where it can be,
otherwise in a client that refuses rather than guesses. It describes
server mode; browser-local mode has none of the server's checks
("Known limits", below).

**Terms.** The server stores a data set in three parts: the whole
**body** (one gzipped JSON file; `PUT /api/datasets/<id>`), its
**metadata** (the row-free list of its versions; `PUT
/api/datasets/<id>/meta`), and each **version's rows**
(`/api/datasets/<id>/versions/<vid>`), a cache of the body: a reader
that finds no rows for a version reads the body instead. The body's **tag** is its strong
entity tag, `"<updated_at>-<byte_size>"` (`stampTag`,
`server/src/routes.ts`), sent as `ETag` on `GET /api/datasets/<id>` and
on every body `PUT`. Every body write gets a new tag
(`upsertDatasetRow` moves the time on by a millisecond when two writes
would share one). Nothing else moves it: not metadata or version
writes, not version `DELETE`s, not a refused request. A read also says
whether the body's metadata is stored with it (`x-vis-dataset-meta:
stored` or `missing`, on the 200 and the 304).

**The save sequence.** Every data set save — the editor's, and a
program's (README, "Programs and MCP clients") — is `writeDatasetTriplet`
(`lib/storage/datasetTriplet.ts`), in this order:
Every save gets an id of its own (`newSaveId`: 32 hex digits, minted
by the client for each save, known to no one else).
1. `DELETE` each version the save removes, under the base tag, each
   naming the save (`x-vis-save: <save id>`), six at a time
   (`VERSION_REQUESTS_AT_ONCE`, `syncDatasetVersions.ts`). This only
   asks: the server refuses (423) a version something holds, or (424)
   one it cannot check (rule 3), and otherwise accepts the removal under
   that save and deletes nothing. First, so a refusal stops the save
   before anything is replaced. Every delete is answered before the save
   stops (`deleteRemovedVersions`), so the editor's adapter learns every
   version refused, not only the first (`putDatasetTriplet`).
2. `PUT` the whole body under the base tag, with
   `x-vis-versions-managed: 1`, naming the save again with how many
   versions it asked to remove (`x-vis-save`, `x-vis-removal-count`):
   two short headers however many versions it removes. (One token per
   removed version, as before, made a header past Node's 16 KB at a
   few hundred versions — a 431 that Try again repeated forever.) The
   server checks those removals, this save's and no one else's, again,
   and refuses (423) if something took one up since. The answer carries
   the new tag.
3. `PUT` the rows of each version not yet written from this process,
   under the new tag, six at a time.
4. `PUT` the metadata under the new tag. Last: a save cut off before it
   leaves the metadata empty (`null`), which the next boot repairs from
   the body (§14), never metadata that lists rows that are not stored.
   This write is where a removed version's rows are deleted: the server
   purges the rows of every version this save's accepted removals took
   out (checked again at step 2), and of every other version the
   metadata no longer lists that nothing holds, judged with what the
   metadata said of it before step 2 (rule 3). So a save stopped at any
   step before its end has deleted no rows.

One data set's requests take turns on the server (`inDatasetTurn`), and
one data set's saves take turns in the tab (`datasetWriteTails`,
`httpAdapter.ts`), so neither ever compares against a write half done.

#### Rule 1. Every write names the copy it was made from
Every request that writes or deletes any part of a stored data set
names, in `If-Match`, the stored body the change was made from. A save
is checked against the body its change was applied to, not against the
newest tag the tab has seen for that id. A copy that cannot name its
body is read again before a change is made on it.

- **Server.** `assertDatasetAt` (`server/src/routes.ts`), called first
  on the body `PUT`, the metadata `PUT`, the version `PUT` and
  `DELETE`, and the data set `DELETE`, inside the data set's turn, so
  the compare and the write are one step: of two saves made from one
  tag, exactly one lands. Only a strong tag in the header's list
  matches; `*` and `W/"…"` never do. A data set that is not stored
  needs no tag: a body `PUT` creates it; a metadata or version `PUT`
  writes nothing and answers 204, so a write trailing a delete can't
  bring it back; a `DELETE` answers 204.
- **Client.** `httpAdapter.ts`. A body read from the server is recorded
  as stored at its tag (`adoptDatasetBody` → `storedAs`); so is a copy
  whose save landed (`markStored`), and a copy whose body landed but
  whose later steps failed (`bodyStoredAs`). `saveDatasets(datasets,
  previous)` links each changed copy to the copy it was made from
  (`changedFrom`, through `linkChange`), and `baseOf` follows those
  links back to the nearest stored body, whose tag and version ids
  become the save's `baseTag` and `priorVersionIds`. Only what a later
  save needs is kept: a link points at the nearest copy that is a stored
  body, whose body landed, or whose own save is still queued or on its
  way (`writesPending`, since it may yet land) — an unsaved copy whose
  save failed or was never sent, and that a newer copy replaced, is
  skipped, and `baseOf` skips again any such copy whose save ended
  since the link was made. A copy's link is cut the moment it becomes a
  stored body (`settled`). So while saves keep failing (offline, say)
  the tab holds the copy in memory and the stored body it was made
  from, not one copy and its text per edit. A queued save of an older
  copy keeps its own links and still names its body. `datasetTags` (the
  last tag read or saved per id) only tells whether a copy's text IS
  the stored body (`storedCopy`); a save never names it, because a read
  that never reached memory (a preview, a publish) moves it while the
  tab still holds an older copy. A copy is never taken as stored by its
  text while a save of an earlier copy of that data set is still to
  land (`earlierWritePending`; every copy a save is asked for counts as
  on its way from that moment): an edit undone while the edit's own
  save was queued matched the old body, counted as stored and was never
  sent, and the queued save then stored the edit.
  `refreshDataset` reads a copy of unknown origin again, whole; a
  stored body whose text is exactly the copy in memory is answered as
  that copy, now recorded as stored.
  A save whose body landed and whose rows or metadata did not is not
  finished: the adapter records the body's tag (`metaPending`), the
  copy does not count as saved (`isDatasetSaved` is false), and the
  next save of it writes the missing rows and the metadata under that
  tag without sending the body again (`finishDatasetSave`). A save whose
  answer never came (or a server error a proxy may have sent after the
  body landed) leaves it unknown whether its body is stored
  (`uncertainSaves`); the next read of that data set asks, through
  `x-vis-dataset-meta`, and a stored body without metadata is finished
  the same way. So is one the read finds to be exactly the copy in
  memory: a body of this tab's that landed though the tab heard a
  refusal (a retrying proxy sent it again, and the repeat got the 412).
  So after any failed step that follows a landed body, the tab ends
  with the metadata written or the data set flagged (rule 6).
  `mutateDatasetBodyAtom` (`store/atoms.ts`) asks the server before a
  change (a conditional `GET`: 304 when the copy is current, the newer
  body otherwise), and puts a body it had to read into memory before
  changing it, so the change is a change FROM that copy. It does not
  ask while a save of that data set is still on its way, or when the
  copy in memory is a change not saved yet from a stored body this tab
  knows (`refreshDataset` answers the copy itself): replacing it would
  drop work, and its save names that body, so the server refuses it
  (412) if the body has moved on and the change is made again on the
  server's copy (below).
  A data set delete (`deleteDatasets`) names the last body this tab read
  or saved (`datasetTags`), else the tag the library index was read with
  (`indexTags`, from `GET /api/dataset-tags`, read before `?view=index`
  so a data set saved between the two reads is refused, not deleted);
  knowing neither, it names none and is refused (428): "changed" when
  the tags were read and it was not among them (stored since), and
  "untagged" when the read of the tags failed (`indexTagsFailed`), since
  then the tab could not learn which copy is stored and nothing says it
  changed. The tags have a path of their own because a server from
  before it answers that path 404 (one request, no rows), where it
  answers an unknown view of `/api/datasets` with every body; with no
  tags, a delete of a data set this tab never opened is refused
  ("untagged") until a reload reads them.
  The content-migration write-back (`migrateStoredDatasets`, when the
  server's datasets stamp is behind this build) reads each data set on
  its own, with its tag, and saves a body the migration changed as a
  change from that read, so the save names it; the collection is
  stamped current only once every data set is in the new shape. Several
  tabs can run it at once. A save the server refuses — someone saved
  that data set first (412, 428), or the save would remove a version in
  use (423) or one the server cannot check (424) — is read again:
  counted done when the body read no longer needs the migration (the
  other tab brought it forward), else brought forward and saved again,
  three tries at most (`MAX_MIGRATION_ATTEMPTS`). A data set still
  refused after that is left behind for the session (`leftBehind`):
  logged, still listed in the library, its reads refused ("… stored in
  an older format that this page could not bring forward …"), the
  stamp left for the next session's pass; the rest of the library loads
  and reads as usual. Any other failure (no answer, a server error)
  fails the pass, and with it every lazy data set read, until a later
  read's pass succeeds.
- **Refused.** No `If-Match` on a stored data set: **428**, "This save
  does not say which copy of the data set it was made from, so it was
  not applied. Reload the page and make the change again." A tag that is
  not the stored body's: **412**, "The data set changed since this copy
  was read; the save was not applied." ("No such data set is stored; the
  save was not applied." for a tag on a data set that is not stored).
  Nothing is written before either. The adapter reports both as
  `DatasetConflictError`. The editor's store then reads the server's
  copy (`refreshDataset(…, { force: true })`), makes again on it, in
  order, every change whose body never landed (`catchUpDataset`; a
  change whose body landed is stored, rule 2), and saves again, up to
  three times in a row (`MAX_DATASET_CATCH_UPS`). The user sees nothing
  unless that fails (rule 6).
- **Tests.** `server/src/routes.test.ts`, "conditional data set saves":
  "answers a body PUT with the tag a read of that body carries", "gives
  every body write its own tag, even an identical one", "two clients
  each add a version from the same copy, and both survive", "of two
  saves sent at once from one tag, exactly one lands", "refuses metadata
  and version rows derived from a body that has since been replaced",
  "refuses a conditional save of a data set that is not stored",
  "matches neither * nor a weak tag", "refuses every write to a stored
  data set that names no copy, writing nothing", "a write for a data set
  that is not stored creates nothing but the body", "lists every stored
  body's tag, the one a read carries, without its rows" (`GET
  /api/dataset-tags`), "says whether a stored body's metadata is stored
  with it". `lib/storage/httpAdapter.test.ts`, "conditional data set
  saves": "names
  the tag of the body it read, then the tag each save returns", "names a
  tag a proxy marked weak in its strong form", "names the body it was
  made from, not the last body read", "saves a data set it has no tag
  for without a condition", "reports a refused save as a conflict and
  keeps it out of the baseline", "hydrates metadata only for the body it
  read", its "what a save remembers of a data set's earlier copies"
  block ("lets every earlier copy go once a later one is stored, however
  many edits", "while saves keep failing, keeps no copy between the one
  in hand and the stored body", both with a forced garbage collection,
  and "a queued save of an older copy still names its body, and a copy
  equal to the stored one is not taken as stored before it lands"), its
  "deleting data sets" block ("names the tag of the body it last read or
  saved, else the library index's", "on a server from before the tags
  path: one cheap 404, no corpus read, and deletes of unopened data sets
  refused", "when the tags could not be read, a refused delete is one
  this page could not check, not one that changed", "sends no tag for a
  data set it knows none for, and the refusal comes back as changed")
  and its "refreshDataset" block ("reads a copy of
  unknown origin again, whole", "forced, reads the server's copy over an
  unsaved one and stops sending that one", …); "datasets": "runs two
  saves of one data set in order, never interleaved"; "per-version
  dataset bodies": "does not write metadata over a failed version sync"
  (and the same copy saved again finishes the save, body not resent);
  "data set content migrations write back one data set at a time":
  "saves each migrated data set under the tag of the body it read, then
  stamps", "does not stamp while a write failed, and tries again on the
  next read", and, on the real server, "two tabs bringing the data sets
  forward at once (the real server)": "the tab refused because the other
  brought a data set forward first counts it done", "a body still in the
  old shape after a refusal is brought forward and saved again", "a data
  set whose save stays refused is left behind, and the library still
  loads" (423 three times, a fresh read each). `store/datasetConflict.test.ts` (the
  editor's store and adapter against the real server handler): "keeps
  both when this session's copy is older than the server's", "keeps both
  when the other session's save lands between this one's read and
  write", "makes every change not yet saved again, in order, after a
  refusal", "a refused save writes nothing", "names the copy it holds
  after a separate whole-body read", "refuses a copy of unknown origin,
  and reads it again before a change", "holds on to no earlier copy of
  the data set once later edits are saved", "a save whose body landed
  and whose metadata did not ends with the metadata written", "finishes
  a save whose body a retrying proxy sent twice, though the second was
  refused". `DataTrashButton.smoke.test.tsx`: "says when this page could
  not check which copy is stored, not that it changed". The two-editor
  test (below).

#### Rule 2. A retry stores a version once, and never redoes a stored change
What is guaranteed, exactly: a version id is stored at most once in a
data set's metadata (and, through the client, in its body); and a
change whose body landed is stored, so it is never made again — not on
this tab's copy, not on someone else's later one. Only a change whose
body never landed is made again after a refusal or a failure. A save
refused at step 3 or 4 has already stored its body; made again on
someone else's copy, made since from that body, the change would undo
whatever they changed after it (a rename of theirs put back to this
tab's), and on any copy it could add a version a second time.

- **Client.** The store (`store/atoms.ts`) records which changes each
  save's copy held (every change unsaved when the save was asked for,
  `unsavedNow`, since the copy in memory holds them all). When the
  adapter answers that this copy's body landed and a later step did
  not (`DatasetSaveOutcome` `failed` or `conflict` with `bodyStored`),
  those changes are stored (`changesStored`): their callers hear so,
  and no catch-up makes them again (`followDatasetOutcome`). What is
  left is only the save's rows and metadata: when the stored body is
  still this one, the next save or Try again writes them
  (`finishDatasetSave`); when someone has saved since, their save wrote
  complete rows and metadata, and there is nothing left to do. Of a run
  of changes, some whose body landed and some not, only the ones whose
  body never landed are made again. A change whose save's answer never
  came may have landed, and is made again; `applyDatasetChange`, the
  one place a `DatasetMutation` is run, keeps the first of any version
  id its result lists twice, and a change mints its version ids outside
  the mutation or remembers them across runs (`commitDatasetVersion`,
  `appendImportVersion`, `acceptDataOffer`), so a second run adds the
  same id and the dedupe catches it. A change made from a copy whose
  body already landed names that body's tag (`bodyStoredAs`), so the
  save is not refused because of its own earlier body write; the same
  copy saved again sends only what is missing, its rows and metadata
  (`finishDatasetSave`, rule 1), not the body a second time.
- **Server.** `assertDatasetMetaJson` refuses metadata that lists a
  version id more than once, so a client that skipped the client step
  fails loudly instead of storing the repeat. The server never parses a
  body, so the body itself is not checked.
- **Refused.** **400**, "Dataset meta lists a version id more than
  once". That save's body is stored and its metadata is not, which
  reads as un-hydrated (§14). The editor reports it as a save that
  failed, its body stored (rule 6).
- **Tests.** `routes.test.ts`: "refuses metadata that lists a version
  twice". `datasetConflict.test.ts`: "stores each version once when
  another edit lands before the metadata save", "flags a change it could
  not save, and saves it on a retry" (each stored id once), "a change
  whose body landed is not made again over someone else's later edit"
  (their name stays, here and on the server, the flag goes, nothing is
  sent), "of a run of changes, makes again only those whose body never
  landed". `httpAdapter.test.ts`: "retries a save whose body landed under
  that body's tag". The two-editor test.

#### Rule 3. The server decides what can be deleted
The server refuses every removal it is asked for, and every data set
delete, that what is stored at that moment shows in use: a version
`DELETE` while a stored chart or a published copy holds the version; a
save's body `PUT` when a chart took up, since its `DELETE`, a version
that save asked to remove; a data set `DELETE` while a stored chart is on
the data set or a published copy is pinned to one of its versions. It
judges from what is stored at the moment of the request, not from the
asking tab's list of charts, which can be hours old. A removal it
cannot judge (the data set's metadata is missing, and a chart with no
list of its own is on it) is refused as unchecked (424), not as in use.
What this guarantees: a version something holds when its removal is
asked, and still holds when the save's body is written, is not removed.
What it does NOT guarantee ("Known limits"): a chart that takes a
version up after the body that dropped it landed, before that save's
metadata, loses the version's rows (that metadata purges every version
its save's accepted removals took out); a body that drops a version
without asking (a client that skips the `DELETE`, or whose body does
not name the save) is stored unchecked, and the held version's rows
are then kept, but the body and the metadata no longer list it; and a
body `PUT` without `x-vis-versions-managed` (a client from before
version rows) clears every version's rows, held or not ("Not
covered"). The server can't see the deleting tab's unsaved editor
draft, so the client's own check stays too.

- **What "uses" means** (`server/src/datasetUse.ts`: `heldVersionIds`,
  `versionHolds`, `visualsOnDataset`, `pinnedVersionIds`). A version is
  held by every stored chart on the data set that lists it
  (`dataVersionIds`), a chart in the Trash included; for a chart with no
  list of its own, by that chart for every version the stored metadata
  does not mark `scoped` (when the metadata is missing, whether a
  version is scoped is unknown: `versionHolds` answers it as `unknown`,
  and `heldVersionIds` counts it held); and by every published-embed
  record pinned to it (`versionId`, with `publishId` and
  `publishedUrls` set; matched on the version id alone). A template
  holds nothing. A data set is in use while any stored chart other than
  a template is bound to it, Trash included, or a published copy is
  pinned to any of its versions. The browser makes the same judgement
  before it offers a delete (`library/lib/versionUsage.ts` over
  `lib/visualDataVersions.ts`, plus the editor's draft through
  `editorDraftUse`; `datasetUseCounts` for a whole data set; §2.4a).
- **Server, per removal path** (`server/src/routes.ts`):
  - `DELETE /api/datasets/<id>/versions/<vid>` (`handleDatasetVersion`)
    deletes nothing. It names the save it belongs to (`x-vis-save`;
    without it, 400). It is refused while the version is held (423), or
    while the server cannot tell (424, `assertRemovable`); otherwise the
    server accepts the removal and remembers in its memory that this
    version is to leave the data set at this body's tag, as part of that
    save (`AcceptedRemovals`, one group per save id, holding the data
    set, the tag and the versions). No file or row is touched. A save id
    already holding removals of another data set or tag is refused
    (400).
  - The body `PUT` names its save and how many versions that save asked
    to remove (`x-vis-save`, `x-vis-removal-count`): constant in size,
    however many versions go. The save's group is taken out of the
    server's memory as the request arrives, so it is used once, by that
    save, whatever then becomes of the request. In the data set's turn
    and before anything is written, the server checks those removals,
    and no others, against what is stored now: a chart may have taken
    one up since its `DELETE`, while the body was on its way (an upload
    can take minutes). One held: refused (423), nothing written, and
    nothing else changes — the tag stays, so no one else's save is
    refused for this one, and a save whose body already landed still
    finishes. Removals the server does not hold in full — no group for
    that save, one of another data set or tag, or fewer removals than
    counted (they lapsed: a save's removals wait ten minutes from its
    first `DELETE`, `REMOVAL_LIFETIME_MS`, for its body to arrive; or a
    restart lost some or all of them) — cannot be checked: refused
    (412), nothing written, and the client reads again and asks again.
    A body that counts no removals is checked against none: a save
    whose body never comes (a closed tab, a body refused for its size)
    lapses unseen, and since no other client knows its id, never
    refuses anyone else's body. Before save ids, each removal had a
    token of its own and the body `PUT` listed them all, one header
    that a few hundred removals pushed past what Node (16 KB) and many
    proxies (8 KB) accept; before tokens, removals were kept per data
    set, so another client's body at the same tag was refused for them.
    The body write records, for the metadata write that follows it
    (`LastBodyWrites`): the new tag, the versions its accepted removals
    took out (with those of a body it replaced whose metadata never
    came), and the scoped flags the metadata held just before (the
    body write clears the metadata).
  - `PUT /api/datasets/<id>/meta`: the metadata write purges the stored
    rows of versions it no longer lists. This is the only place a
    removed version's rows are deleted, so a save stopped before its
    end has lost no rows. The versions the body write at this tag took
    out through its accepted removals, checked again in that write's
    turn, go. Any other version the metadata drops (a client skipped
    the `DELETE`, or its body named no save) is judged now: one held is
    kept and logged ("metadata no longer lists version(s) … that a chart
    or published copy holds; their rows were kept"); whether a chart
    with no list holds it comes from the scoped flags the metadata had
    before the body write, never from the new metadata, which no longer
    lists it (judged from that, every dropped version read as unscoped,
    held by every such chart, kept, and logged again on every later
    metadata write). A version neither knows of counts as held. The
    metadata still lands, because refusing it would leave the data set
    with none.
  - `DELETE /api/datasets/<id>`: refused while a stored chart is on the
    data set, or a published copy is pinned to a version its metadata
    lists or holds rows for. With the metadata missing (a save cut
    off), the server cannot list every version — one whose rows were
    never split has no row of its own, and the server does not read
    bodies — so the delete is also refused while any published copy is
    pinned to a version no other data set's metadata or rows account for
    (version ids are unique in a library). A reload repairs the metadata
    (the boot's index read, §14), and the delete can be asked again. A
    data set deleted takes with it every save's removals asked of it,
    and what its last body write recorded.
- **Refused.** **423** (not 409, which the browser reads as "this build
  is behind", §14). A version delete, or a body `PUT` refused for one of
  its own accepted removals, answers `{ "error": "A visualization or a
  published copy uses this data version, so it was not deleted.",
  "versionIds": ["<vid>"] }` ("… started using this data version …" from
  the body `PUT`, naming every held one). A removal the server cannot
  check answers **424**, `{ "error": "This data set's list of versions
  is not stored, so the server cannot tell whether a visualization uses
  this data version. It was not deleted. Reload the page and try
  again.", "versionIds": [...] }`. A body `PUT` whose save's removals
  the server does not hold in full answers **412**, "The removal of a
  data version this save asked for is no longer on record, so the save
  was not applied. Read the data set again and make the change again.",
  which the adapter reports like any 412 (rule 1). A data set delete
  answers "1 visualization uses this data set, so it was not deleted."
  ("2 visualizations use …") or "A published copy is pinned to a
  version of this data set, so it was not deleted.", naming no version;
  one the server cannot check answers **424**, "This data set's list
  of versions is not stored, so the server cannot tell whether a
  published copy uses one of them. It was not deleted. Reload the page
  and try again." On a save, the adapter throws `DatasetInUseError`
  carrying the versions refused (`refusedVersionIds`; empty when none
  was named), whichever of the two requests answered 423, or
  `DatasetUncheckedError` (a kind of it) when every refusal was a 424.
  One save sends every data set in memory that is not stored, and each
  gets its own answer (`DatasetSaveOutcome`: stored, conflict, in use
  with the ids and whether it was unchecked, failed), carried on the
  error the save rejects with (`withSaveOutcomes`, `saveOutcomesOf`);
  the store follows each data set from its own answer
  (`followDatasetOutcome`), so a refusal or failure of one never leaves
  another's caller waiting. A data set delete never throws:
  `deleteDatasets` answers each data set's outcome by id (`deleted`,
  `in-use`, `changed` for a 412 or 428, `untagged` for a 428 when the
  tags could not be read (rule 1), `unchecked` for a 424, `failed`),
  and `deleteDatasetsAtom` forgets only the ones deleted, after the
  answer, and hands the outcomes to its caller. One save carries every
  change the tab has not saved yet, so in the editor's store
  `saveDatasetChange` takes back only the changes that removed a
  refused version (each unsaved change records the versions it
  removed, `UnsavedChange.removes`; when the server named none, every
  unsaved removal), reads the server's copy and makes the rest again on
  it (`catchUpDataset` with `undo`), so a removal of a version nothing
  holds, queued beside a refused one, still goes — and, since an
  accepted removal deletes nothing, nothing of the refused save was lost
  on the way. A caller that asked with `{ stored: true }` gets the
  `DatasetInUseError` (or `DatasetUncheckedError`) only when a version
  its own change removed was refused. The user sees, in the Data tab,
  "Nothing was deleted: a visualization or a published copy started
  using this version. Reload the page to see what uses it." ("Nothing
  was deleted: the server could not check what uses this data set's
  versions right now. Reload the page and try again." for a 424;
  §2.4a, "Deleting stored versions"), or, in the Data trash, "“sales”
  was not deleted because a visualization or a published copy uses
  it." ("… because the server could not check what uses it. Reload the
  page and try again." for a 424; "… because this page could not check
  which copy of it is stored. Reload the page and try again." for
  `untagged`; §2.4a, "The Data trash").
- **Tests.** `routes.test.ts`, "the server decides what can be deleted":
  "keeps a version on a chart's own list", "a version delete removes
  nothing by itself; the metadata that leaves it out does", "refuses the
  body that drops a version a chart took up after its delete was
  accepted" (the tag stays; the save's removals are used up), "another
  client's body at that tag is checked against no removal but its own",
  "a removal is presented by the save that asked for it, once, for this
  data set only" (also: a body counting more removals than its save
  holds is refused, a save id reused for another data set is refused,
  and a removal naming no save is refused), "one save's removals,
  however many, are named by its one save id", "a removal whose body
  never comes refuses no one else's body", "a body refused for its own
  removal leaves the tag, so a save whose body already landed
  finishes", "a mixed removal refused in part leaves every version's
  rows stored", "an accepted delete is checked only against the body it
  was made at", "keeps a version a chart attached after the deleting
  tab loaded", "a chart with no list holds the versions that are not
  scoped", "a version removed through its save loses its rows, though
  a chart with no list is on the data set" (and nothing logged about
  rows kept), "a version
  dropped without a removal is judged by whether it was scoped, not
  kept for not knowing", "refuses a removal it cannot check as
  unchecked, not as in use", "a chart in the Trash still holds its
  data; a template holds none", "keeps a version a published copy is
  pinned to", "does not delete a data set whose versions it cannot list
  while a pin may be on one", "a pin another data set's metadata
  accounts for does not keep one with none", "metadata that drops a
  held version lands, and the version's rows stay", "after a restart
  between the delete and the body, the body naming the lost removal is
  refused" (and one naming none is caught by the metadata, which keeps
  the held rows), "a removal never presented lapses: no one's body is
  refused for it, and its own late body is", "a data set's delete drops
  the removals asked of it", "keeps a data set a chart is on, Trash
  included"; "per-version dataset bodies": "a version delete is
  accepted without touching any version's rows".
  `httpAdapter.test.ts`: "DELETEs a removed version's body first, and
  the metadata last", "stops a save whose version delete the server
  refuses, before the body", "names every version the server refused,
  and none when one refusal named none", "answers each data set's
  outcome, one request each, and never rejects"; "a save that removes
  many versions (the real server)": "removes 600 versions in one save,
  naming the save once however many it removes" (and never more than
  six deletes at once).
  `datasetConflict.test.ts`: "does not delete a version another person
  just attached to a chart", "does not delete a version a chart takes up
  while the removal's save is on its way", "a removal the server cannot
  check is taken back, and its caller told so, not that it is in use",
  "a removal refused in part keeps every version's rows, and the rest
  still goes", "takes back only the refused removal when another
  removal is saved with it", and "one save carrying two data sets
  answers each on its own": "a refused removal of X is answered though
  Y's save was refused as older".
  `store/datasetLoading.test.tsx`, "deleting data sets for good":
  "forgets only the data sets the store deleted, and answers each one's
  outcome", "keeps every data set when the store cannot be asked".
  `library/hooks/useDatasetActions.server.test.tsx` (real server):
  "deletes what it may, and says which the server kept and why" (one
  request per data set), "deletes nothing when another person's chart
  took a version up since".
  `library/components/VersionUsage.smoke.test.tsx`: "says so when the
  store refuses because something uses a version now", "says so when
  the server could not check what uses a version, and what to do".
  `library/components/DataTrashButton.smoke.test.tsx`, "the Data trash
  deletes for good": "Empty trash: keeps what the store refused, says
  why, and stays open", "Delete forever: once the store has deleted it,
  it leaves the trash", "says when the server could not check what uses
  a data set, and what to do", "says when this page could not check
  which copy is stored, not that it changed". The client's own check:
  `library/lib/versionUsage.test.ts`. The server's judgement against the
  browser's: `lib/storage/datasetUse.parity.test.ts`, "the server's 'in
  use' never holds less than the browser's" (400 random libraries, with
  the metadata stored and missing). The two-editor test (the held
  version survives every attempt on it, including a version taken up
  while its removal is on its way).

#### Rule 4. Never substitute data
A chart draws, previews and publishes only the versions it holds. When
none of them survive, it shows that its data is missing and can't be
published as "latest"; no other version — not the data set's unscoped
versions, not its latest, which may be another chart's — is drawn in
its place. A chart saved before charts had their own lists still holds
the data set's unscoped versions.

- **Client.** `lib/visualDataVersions.ts` is the rule.
  `visualVersionIds` gives a chart's own list minus the versions the
  data set lost, and nothing else even when that leaves none, or, for a
  chart with no list, the unscoped versions; `visualHoldsNoData` is true
  when the data set has versions and the chart holds none of them. The
  resolvers in `lib/resolveDatasetVersion.ts`, given a chart's list,
  return no version rather than the data set's. In the editor
  `currentRawDatasetViewAtom` gives no view for an empty list and
  `currentDatasetStatusAtom` answers `"no-versions"`; the row fetch
  (`ensureDatasetLoadedAtom`) fetches nothing for it; the canvas says
  "This visualization's data versions were deleted." over "Add a version
  from the data library or upload one." (`ChartCanvas.tsx`). A chart
  keeps that state through a bundle import and the duplicate-data-set
  cleanup: `remapVisualVersionIds` keeps a chart's own list even when
  none of its ids survive (an empty list would read as "no list" and
  draw the unscoped versions). In the
  library the card and the table row add "· data versions deleted" after
  the data set's name, the card offers no preview refresh, and the
  thumbnail refresh skips the chart (`renderSource`,
  `thumbnailBackfill.ts`). `usePublishEmbed` (`store/publishEmbed.ts`,
  behind Publish and Republish) takes a "latest" link's version from
  `visualVersionId` alone and refuses a chart that holds nothing:
  "This visualization's data versions were deleted. Add a version from
  the data library or upload one." ("This data set has no data to
  publish." for a data set with no versions), shown in the Publish tab;
  nothing is sent. A first save stamps no `createdAtVersionId` for such
  a chart (`assembleDraftVisual`).
  A NEW chart is different: when the user attaches a data set that has
  no unscoped version, the draft takes the data set's latest onto its
  own list (`newVisualStartVersionId`, `bindDatasetToDraft`,
  `newVisualSearch`). That is the user choosing data, once; nothing is
  ever substituted for a saved chart.
- **Server.** Not enforced. The publish route checks which fields a
  page may hold (`server/src/publicEmbed.ts`), not which version its
  rows came from ("Not covered", below).
- **Refused.** The publish error above; no request is made.
- **Tests.** `lib/visualDataVersions.test.ts`: "is every unscoped
  version, in data set order, for a visual with no list", "is empty when
  none of the visual's own list survives: no unscoped or latest
  stand-in", "is empty with no list when every version is another
  visual's (scoped): never the latest", "says a visual holds no data
  only when its data set has versions it holds none of", "starts a
  brand-new visual on the last unscoped version, else the data set's
  latest", "lets a visual that holds nothing take a version back onto
  its list", "keeps a list none of whose ids survive, so the visual
  holds nothing rather than the unscoped versions".
  `lib/libraryBundle.test.ts`: "drops listed versions the data set
  doesn't carry, and a pick left off the list; a visual left with none
  holds nothing". `lib/datasetDedupe.test.ts`: "keeps the list of a
  visual whose versions were all deleted, so it still holds nothing".
  `store/datasetLoading.test.tsx`: "fetches nothing for a visual that
  holds none of the versions". `library/components/VisualsTable.smoke.test.tsx`:
  "says a visual's data versions were deleted beside its data set's
  name". `library/components/LibraryPage.smoke.test.tsx`: "the card says
  so after the data set's name and offers no preview refresh".
  `library/lib/thumbnailBackfill.test.ts`: "skips a visual that holds
  none of its data set's versions: it would draw nothing".
  `lib/resolveDatasetVersion.test.ts`: "resolves nothing for
  a visual that holds none of the versions: never the data set's
  latest". `store/visualDataVersionActions.test.tsx`, "a visual whose
  data versions were deleted": "draws nothing — not the unscoped
  versions, not the data set's latest — until a version is added", "a
  new draft bound to a data set with only scoped versions takes its
  latest onto its own list". `store/publishEmbed.test.tsx`: "refuses a
  visual whose listed versions were all deleted: no request, never the
  data set's latest", "refuses a visual with no list when every version
  is another visual's". `lib/newVisualSearch.test.ts`: "names the data
  set's latest when it has no unscoped version, so the new visual holds
  it". `routes.test.ts`: "a chart with no list holds the versions that
  are not scoped" (the server's side of the unscoped rule).

#### Rule 5. A read never changes what a save is compared against
The adapter's whole-collection `load*` methods are the store's boot
reads: what they answer becomes the baseline the next save of that
collection is diffed against, and that save DELETEs what the baseline
has and the saved list lacks (§14, "Saves send only what changed"). A read that
moved the baseline without the list following made the next save delete
what other people had created since the tab loaded, and put back the
tab's older copy of what they had edited. A bundle download did exactly
that. Anything that only looks reads `adapter.snapshot` instead.

- **Client.** `StorageContentAdapter.snapshot`
  (`lib/storage/adapter.ts`). In `httpAdapter.ts` each whole-collection
  read (`readVisuals`, `readFolders`, `readThemes`, `readEmbedInstances`)
  takes the baseline it records into: the session's own for `load*`,
  none for `snapshot`. A snapshot read changes nothing a later save
  consults and writes nothing: no baseline; not which previews the
  server is known to hold (`uploadedThumbnails` — a read without
  previews emptied it, and every visual then re-uploaded its preview on
  its next save, possibly over another tab's newer one); not which
  example rows the server holds (`adoptPersistedSeedIds` — an adopted
  example is saved as the user's own, so this session's untouched copy
  would be sent over the stored one); not `loaded.*` (which lets a save
  skip the boot read that records those); and no content-migration
  write-back or stamp — a collection stamped behind this build, or not
  stamped, is brought forward in memory only (`upgraded` with no
  baseline). `loadDatasets` is gone from the adapter; `snapshot.datasets`
  (`readDatasets`, which records nothing) is the one full-corpus read,
  used by a bundle download (`buildBundleForVisuals`,
  `lib/libraryBundle.ts`) and by import's collision checks
  (`useImportLibraryBundle`, `store/importBundle.ts`). Its bodies carry
  no tags, so none is a copy a change may be made on: import puts only
  the data sets it ADDS into memory, and a stored data set put into
  memory from it is refused (428) when saved. For data sets, a
  whole-body read that never reaches memory does move `datasetTags`;
  that is why a save names `baseOf`, not `datasetTags` (rule 1).
  `snapshot.embedInstances` is how a purge (`usePurgeVisuals`) finds
  links another tab published since this one loaded; it enters those
  records into the atom before removing them, so their removal is
  saved. `snapshot.visuals` is how the Trash checks that a published
  link's visual is really gone before offering to remove it (rule 6).
- **Policing the callers.** `lib/storage/adapterReadCallers.test.ts`,
  "only the store reads whole collections through the adapter's load
  methods", fails when a source file outside its `STORE_READERS` list
  (`store/atoms.ts`, `lib/exampleSeed.ts` and the two adapters) calls
  `loadVisuals`, `loadFolders` or `loadThemes` on an adapter.
- **Tests.** `httpAdapter.test.ts`, "snapshot reads never change what a
  save is compared against": "visuals: a chart someone else created is
  not deleted by the next save", "visuals: a chart someone else edited is
  not put back to this session's copy", "folders and themes: the same",
  "published-link records: one published elsewhere is seen, and neither
  deleted nor kept", "visuals: a snapshot leaves alone which previews
  the server is known to hold", "a collection not stamped, or stamped
  behind: the snapshot writes no migration and no stamp", "data sets:
  the whole-corpus read leaves an opened data set's baseline alone";
  "the example sandbox in server mode": "a snapshot that finds an example
  on the server adopts nothing a save would act on", "a snapshot of
  folders does not stand in for the read a save needs first"; "data set
  content migrations write back one data set at a time":
  "snapshot.datasets migrates in memory and writes nothing". `datasetConflict.test.ts`: "refuses a copy of unknown
  origin, and reads it again before a change".
  `store/useDeleteVisuals.test.tsx`, "usePurgeVisuals and links published
  from another tab": "takes them down too, entering their records first
  so their removal is saved".

#### Rule 6. A change that could not be saved is shown
A change to a data set that is in the tab's memory but not stored is
shown to the user, never only logged: the chart on screen draws the
unsaved data, so a reload would lose it.

- **Client.** `datasetSaveProblemsAtom` (`store/atoms.ts`), by data set
  id: `{ kind: "conflict" }` after three refused catch-ups in a row;
  `{ kind: "error", reason }` when a save, or the read before a
  catch-up, fails — `reason` is what the tab can tell
  (`datasetSaveFailureOf`): the server could not be reached
  (`unreachable`, no answer at all), it answered with an error
  (`refused`, `ServerRefusedError`), this build is behind the server's
  (`stale`), or none of those (`unknown`); with `bodyStored` when the
  change's body landed and a later step (a version's rows, the metadata)
  did not, so the change itself is stored (rule 2: its caller hears it
  stored, and it is never made again; a Try again whose read then fails
  keeps `bodyStored` while no unsaved change has been made since); and `{ kind: "deleted",
  name }` when someone else deleted the data set while this tab held a
  change to it (the save is refused, 412, and the read before the
  catch-up finds nothing, 404: `DatasetGoneError`). One save sends every
  data set in memory that is not stored, and each is flagged, cleared or
  caught up from its own answer (rule 3, "Refused"). A new data set — an
  upload, a copy, an import — enters memory and is saved through one
  helper (`addNewDatasetsAtom`), so a first save that fails is flagged
  like any other. Its creation is recorded as a change that keeps
  whatever copy it is made on (`createdDataset`), answered like any
  other. That it is not stored yet (`DatasetChanges.unstored`) is only a
  guess: a first save whose answer was lost may have landed, and another
  tab may store the same id (one bundle imported twice). While the guess
  holds, Try again saves the copy again. Any answer that shows the data
  set stored ends it — a save landing, a refusal (428, 412, 423), a body
  stored before a later step failed — and from then on it is caught up
  like any other: the stored copy is read and this tab's unsaved changes
  are made again on it. When that copy is this tab's own body (its text
  is the copy in memory), nothing is made again and only what the
  server says is missing is sent, its rows and metadata (rule 1); when
  it is someone else's, an edit queued here is made on theirs. The
  import that found its data set already stored resolves once memory
  holds the stored copy. A change is marked stored when the copy that
  holds it is stored whole (`isDatasetSaved`), or when that copy's body
  landed (rule 2); a read that replaces a copy that was not stored has
  the changes it held whose body never landed made again on the copy
  read (`mutateDatasetBodyAtom`), never taken as stored. A later save of a data set that lands clears its flag (even a
  save asked for by a change to another data set); so does a catch-up
  (Try again included) that leaves memory holding the store's copy whole
  with nothing left to make again (a refused removal taken back, or a
  change whose body landed before someone else saved over it), and
  deleting the data set. A Try again whose read fails leaves it. A
  deleted one is dropped from this tab as a delete would drop it
  (`forgetDatasets`, shared with `deleteDatasetsAtom`), its unsaved
  changes with it, their callers told why.
  `DatasetSaveBanner` (`components/DatasetSaveBanner.tsx`, mounted in
  `RootLayout` beside the stale-build and sign-in banners, not on embed
  pages) says one sentence per reason, every data set named: "Your last
  change to the data set “sales” was not saved because someone else was
  saving it at the same time." ("… because the server could not be
  reached.", "… because the server refused it.", "Your last change to
  the data set “sales” could not be saved."; "… was saved, but saving did
  not finish because the server could not be reached." when its body
  landed; "The data set “sales” was deleted by someone else, so your
  last change to it was not saved."), then "It will be lost if you
  reload the page." — said only of changes that are not stored ("Your
  change to the data set “sales” will be lost if you reload the page."
  when only some are) — with **Try again** (`retryDatasetSaveAtom`: read
  the stored copy and make again on it the changes whose body never
  landed, finish the rows and metadata of a body of this tab's that is
  still the stored one, or save a new data set no answer has shown
  stored again) for all but the
  deleted ones, which get
  **Dismiss**. A save refused because this build is behind
  (`stale`) is left to `StaleBuildBanner`, which asks for the reload and
  names the data set as the one unsaved change a reload loses ("…your
  unsaved changes are kept, except your last change to the data set
  “sales”: make it again after reloading."). Deletes answer their own
  caller: the Data tab and the Data trash say what the store kept (rule
  3). The visuals' Trash does the same for published links: a link
  whose unpublish failed during a purge keeps its record, and every such
  record is listed in the Trash panel from the stored records, so a
  reload loses none, with **Remove link** (§14, "Trash").
- **Tests.** `datasetConflict.test.ts`: "flags a change it could not
  save, and saves it on a retry", "Try again clears the flag once memory
  is the stored copy, even with nothing left to save", "drops a change to
  a data set someone else deleted, says so, and forgets the data set",
  "flags a new data set whose first save failed, and Try again saves
  it", "a save whose body landed and whose metadata did not ends with the
  metadata written" (its caller waiting with `{ stored: true }` hears
  it stored), "a Try again whose read fails still says the change is
  stored", "a change whose body landed is not made again over someone
  else's later edit", "one save carrying two data sets answers each on
  its own": "a failed save of X is shown though Y's save was refused as
  older", and "a new data set the server turns out to hold": "its first
  save landed though the answer was lost: Try again finds it stored and
  finishes it", "an edit made while its first save was on its way
  survives that save's lost answer", "someone else saves it before this
  tab's queued edit lands: the edit is made on their copy", "two tabs
  importing one bundle: the second finds the data set stored and holds
  the stored copy".
  `components/DatasetSaveBanner.smoke.test.tsx`: "names the data set,
  says why the change was not saved, and what a reload costs", "one
  sentence per reason, every data set named", "says what it can tell
  about why, and claims no reason it cannot", "says a reload loses a
  change only when the change is not stored", "says when someone else
  deleted the data set, offers only Dismiss, and goes when dismissed",
  "leaves a save refused as this tab being out of date to the reload
  banner, which names it", "Try again saves the change once the server
  answers, and the banner goes". `useDatasetActions.server.test.tsx`, "a
  new data set whose first save fails": "a copy is flagged, not only
  logged, and Try again saves it". `VersionUsage.smoke.test.tsx`: "points
  to the page's Try again when the delete could not be saved", "says so
  when someone else deleted the data set meanwhile, not to try again".
  `DataTrashButton.smoke.test.tsx`: "a delete that did not reach the
  server keeps the data set and says to try again".
  `store/useDeleteVisuals.test.tsx`: "keeps the record of a link whose
  unpublish failed, names it, and still deletes the visual".
  `library/components/TrashButton.smoke.test.tsx`: "Empty trash reopens
  the panel with the warning; Remove link clears it once the link comes
  down", "lists a link an earlier purge left online from its stored
  record, after a reload", "never offers a link whose visual the store
  holds, though this tab does not", "offers nothing until the visuals
  have come from the store".

#### The two-editor test
`store/twoEditors.random.test.ts`, "two editors, one data set, random
order, the real server", one case per seed ("seed 1", "seed 2", "seed
3", … eighteen in all). Editor A is the editor's own store over the HTTP
adapter; editor B is a second adapter doing what a second browser does:
read, change, save, and on a refusal read again and make the change
again. Both write to the real server handler
(`src/testSupport/realDatasetServer.ts`: `createHandler` with its SQLite
index and files in temporary directories, behind the global `fetch`),
and B's saves land at random points inside A's requests (between A's
read and write, and between the requests of one save). Each editor adds,
removes and renames at random, and both keep trying to remove a version
a chart holds; and just before one of A's body writes, B sometimes puts
the version A is removing on a chart of its own (after A's version
`DELETE` was accepted, before the body that drops it lands), so that
removal must be refused too. At the end: every version either editor added and nobody
deleted is stored, once; the body, the metadata's list and the stored
rows agree; every held version is still there; no request got a 5xx. The
random choices come from a seeded generator, so a failing seed can be
run again on its own. `store/datasetConflict.test.ts` and
`library/hooks/useDatasetActions.server.test.tsx` run on the same real
server.

#### Every path that reads or writes a data set
Found by searching for every caller of the adapter's data set methods,
every writer of `loadedDatasetsAtom` and `loadedDatasetsBaseAtom`, every
caller of `mutateDatasetBodyAtom`, and every route under
`/api/datasets`. "Server" means the server refuses; "client" means the
browser does.

*Server routes* (`server/src/routes.ts`):

| Path | Reads or writes | Rules | Enforced where |
|---|---|---|---|
| `GET /api/datasets` (`listDatasets`) | Reads every body, no tags | 5 | Client: only `snapshot.datasets` calls it, and writes nothing from it |
| `GET /api/datasets?view=index` (`composeDatasetIndex`) | Reads every data set's metadata; the content-migration pass reads its ids | — (read only) | — |
| `GET /api/dataset-tags` | Reads every body's tag, without opening a file (a server from before it: 404) | 1 | Server answers; the client names these when it deletes a data set it never opened |
| `GET /api/datasets/<id>` (`getDataset`) | Reads one body, its tag, and whether its metadata is stored (`x-vis-dataset-meta`); 304 on `If-None-Match` | 1 | Server issues the tag |
| `PUT /api/datasets/<id>` | Writes the body; without `x-vis-versions-managed`, clears every version's rows | 1, 3 | Server: `assertDatasetAt` (428, 412); `assertClientCurrent` (409); the removals of the save it names (`x-vis-save`, `x-vis-removal-count`), checked again (`assertRemovable`, 423, 424); removals not held in full (412) |
| `PUT /api/datasets/<id>/meta` | Writes the metadata; purges the rows of versions it doesn't list (the only place a removed version's rows go): those its body's save removed, and any other nothing holds | 1, 2, 3 | Server: `assertDatasetAt`; `assertDatasetMetaJson` (400); `LastBodyWrites`, `heldVersions` (held rows kept, logged) |
| `GET /api/datasets/<id>/versions/<vid>` | Reads one version's rows | — (read only) | — |
| `PUT /api/datasets/<id>/versions/<vid>` (`handleDatasetVersion`) | Writes one version's rows; nothing without the data set | 1 | Server: `assertDatasetAt` |
| `DELETE /api/datasets/<id>/versions/<vid>` (`handleDatasetVersion`) | Deletes nothing: accepts the version's removal at the body's tag, in server memory, under the save it names (`x-vis-save`; none: 400); lapses ten minutes after that save's first | 1, 3 | Server: `assertDatasetAt`; `assertRemovable` (423, 424) |
| `DELETE /api/datasets/<id>` | Deletes the data set and every version, and the removals asked of it | 1, 3 | Server: `assertDatasetAt`; `visualsOnDataset`, `heldVersionIds` (423); with no metadata, a pin no other data set accounts for (424) |
| `PUT`/`DELETE /api/visuals/<id>`, `/api/embed-instances/<id>` | Change which versions a chart holds and which a published copy pins | 3 (they are what the server reads when it judges a delete) | Not a data set write; unconditional per item |

*The storage adapter* (`lib/storage/httpAdapter.ts`) and its callers:

| Path | Reads or writes | Rules | Enforced where |
|---|---|---|---|
| `loadDatasetIndex`, from `store/atoms.ts` `datasetIndexBaseAtom.onMount` and the adapter's `ensureSeedAdoptionsKnown` | Reads `GET /api/dataset-tags`, then `?view=index`. A data set with no metadata: reads the body, writes its version rows and metadata (`hydrateDatasetMeta`) | 1 | Server; the writes name the tag of the body just read |
| `loadDataset`, from `atoms.ts` `getDatasetBody` (used by `mutateDatasetBodyAtom`, `commitDatasetVersion`, `appendImportVersion`, `acceptDataOffer`, `addLibraryData`, `VisualLoader`, `EditDataModal`, `useEditDataset`, `useCreateNewDataset`, `useDatasetActions`) and `ensureDatasetLoadedAtom`; `usePublishEmbed`; `DataPreviewModal`; `useDatasetSizes` | Reads one body, recorded with its tag (`storedAs`) | 1, 5 | Client |
| `loadDatasetVersion`, from `atoms.ts` `ensureDatasetLoadedAtom` and `ensureVersionRowsLoadedAtom`; `usePublishEmbed`; `addLibraryData` (`loadVersionView`); `findStoredCopyOfUpload`; `useUploadDatasetToLibrary`; `DataPreviewModal`; `useDatasetSizes` | Reads one version's rows. On a 404, reads the body and writes its version rows (`splitDatasetVersions`) | 1 | Server; the writes name the tag of the body just read |
| `saveDatasets(datasets, previous)`, from `atoms.ts` `loadedDatasetsAtom` (every memory write below) | The save sequence (`putDatasetTriplet` → `writeDatasetTriplet`), or, for a copy whose body is stored and whose rows or metadata are not, those alone (`finishDatasetSave`); rejects with every data set's own answer (`withSaveOutcomes`) | 1, 2, 3, 6 | Server and client |
| `saveDatasets(seed.datasets)`, from `lib/exampleSeed.ts` `applyExampleSeed` (first run, empty library) | Creates the example data sets | 1 | Server: a stored one is refused (428); the failure is logged and the seed retried next boot |
| `persistSeedPromotions` (inside the adapter: a user's own chart points at an example data set) | Creates that data set (`putDatasetTriplet`) | 1 | Server: refused (428) if someone stored it meanwhile |
| `migrateStoredDatasets`, the content-migration write-back (`ensureDatasetsCurrent`, before every lazy read) when the stored datasets stamp is behind | Reads each data set on its own with its tag (`GET /api/datasets/<id>`), four at a time; saves each body the migration changed through the save sequence; on a refusal (412, 428, 423, 424) reads it again (done if already brought forward, else again, three tries), then leaves it behind for the session; stamps the collection only when every data set is in the new shape | 1 | Server; each save names the tag of the body it read |
| `refreshDataset`, from `atoms.ts` `mutateDatasetBodyAtom` and `catchUpDataset` | Conditional read; the answer replaces the copy in memory (a body whose text is that copy's is answered as the copy itself); forced, a 404 is `DatasetGoneError` (someone else deleted it) | 1, 6 | Client |
| `isDatasetSaved`, from `atoms.ts` | Nothing; says whether a copy is the stored one, whole (false while its rows or metadata are this tab's to finish) | 1, 6 | Client |
| `deleteDatasets`, from `atoms.ts` `deleteDatasetsAtom`, behind `useDatasetActions.ts` `useDeleteDatasetsForGood` (Data trash) | Deletes whole data sets, one request each, naming the last tag known (`datasetTags`, else `indexTags` from `GET /api/dataset-tags`); answers each one's outcome, never rejects | 1, 3, 6 | Server (423, 424, 412, 428); the atom forgets only what was deleted, and the Data trash says which were kept and why (`untagged` when the tags could not be read) |
| `snapshot.datasets`, from `libraryBundle.ts` `buildBundleForVisuals` and `importBundle.ts` `useImportLibraryBundle` | Reads every body; a corpus stamped behind is migrated in memory, nothing written | 5 | Client |
| `snapshot.visuals` / `folders` / `themes`, from `buildBundleForVisuals`; `snapshot.visuals`, from `useDeleteVisuals.ts` `confirmOrphanedLinks`; `snapshot.embedInstances`, from `usePurgeVisuals` | Read whole collections; change no adapter state and write nothing (a collection stamped behind is brought forward in memory only) | 5 | Client; `adapterReadCallers.test.ts` |

*Memory writes* (`store/atoms.ts` and its callers). Every write to
`loadedDatasetsAtom` saves (`saveDatasets(next, prev)`); a write to
`loadedDatasetsBaseAtom` only changes memory and sends nothing.

| Path | Reads or writes | Rules | Enforced where |
|---|---|---|---|
| `saveDatasetChange` / `catchUpDataset`, behind `mutateDatasetBodyAtom` | Changes an existing data set | 1, 2, 3, 6 | Server and client |
| `mutateDatasetBodyAtom`, browser-local branch (no `refreshDataset`) | Changes an existing data set in memory and the local store | — | None ("Known limits") |
| `addNewDatasetsAtom`, from `importBundle.ts` `useImportLibraryBundle` (the data sets a bundle brings, new ids only), `useDatasetActions.ts` `useDuplicateDatasets` and `useUploadDatasetToLibrary`, `useCreateNewDataset.ts` `useCreateNewDataset` | Adds new data sets (new ids); a failed first save is flagged, and Try again saves it again until an answer shows it stored, then reads the stored copy | 1, 5, 6 | Server creates; a stored id is refused (428), and the client then reads it |
| `loadedDatasetsBaseAtom` from `mutateDatasetBodyAtom` (a copy just read or refreshed), `catchUpDataset` (the server's copy), `ensureDatasetLoadedAtom` (a body read), `evictColdDatasets` and `forgetDatasets` (drop copies: from `deleteDatasetsAtom`, only those the store answered as deleted; from a catch-up, one someone else deleted) | Memory only | 1 (a copy read carries its tag) | Client |

*Changes to an existing data set* — every one through
`mutateDatasetBodyAtom`:

| Path | Reads or writes | Rules | Enforced where |
|---|---|---|---|
| `VersionBadge.tsx` (`editVersionNote`) | A version's note | 1, 2, 6 | Server and client |
| `DatasetNameEditor.tsx` | The data set's name | 1, 2, 6 | Server and client |
| `useRenameField.ts` `useRenameField` | A field's name, in every version | 1, 2, 6 | Server and client |
| `commitDatasetVersion.ts` `commitDatasetVersion` | Appends a version (hand edit, reshape, derived variable, Data-tab edit) | 1, 2, 6 | Server and client |
| `appendImportVersion.ts` `appendImportVersion` | Appends an imported version and the versions its replay makes | 1, 2, 6 | Server and client |
| `dataOffer.ts` `acceptDataOffer` | Appends the versions an accepted offer re-does | 1, 2, 6 | Server and client |
| `useDatasetActions.ts` `useDeleteDatasetVersions` (`{ stored: true }`) | Removes versions | 1, 2, 3, 6 | Server and client |

*Publishing, import and export*:

| Path | Reads or writes | Rules | Enforced where |
|---|---|---|---|
| `store/publishEmbed.ts` `usePublishEmbed` (the Publish tab, `useRepublishVisual`) | Reads one version's rows; writes the public files (`PUT /api/embeds/<publishId>`) and the link's record, whose pin then holds its version | 4, 3 | Client (rule 4); server (rule 3, through the record) |
| `store/useDeleteVisuals.ts` `usePurgeVisuals`, `useRetryUnpublish`, `useRemoveOrphanedLinks` | Read every link record through `snapshot.embedInstances` (a purge also takes down links another tab published); remove public files and link records; list every kept record whose visual is gone, checked through `snapshot.visuals` before it is offered or removed | 3, 5, 6 | Client: a record whose unpublish failed is kept, still pins its version on the server, and stays listed in the Trash panel |
| `lib/libraryBundle.ts` `buildBundleForVisuals` (the library's Download) | Reads through `snapshot` | 5 | Client |
| `store/importBundle.ts` `useImportLibraryBundle` (Import) | Reads through `snapshot.datasets`; adds new data sets | 1, 5 | Server and client |
| `lib/exampleSeed.ts` `buildSeedBundle` (Settings → Sharing → Download bundle) | Reads this browser's own store directly, not the adapter | — | See "Not covered" |

*Browser-local only*: `localStorageAdapter` (`lib/storage/adapter.ts`
over `lib/storage.ts`, IndexedDB), `runDatasetStoreCleanup`
(`lib/datasetSweep.ts`, refuses to run in server mode) — one writer per
tab, no rule ("Known limits").

#### Not covered
- **A body `PUT` without `x-vis-versions-managed`** clears every stored
  version's rows (`clearDatasetVersionRows`), held or not: the one path
  on which a held version's rows go without any check (rule 3 says so).
  The rows are a cache of the body, so data is lost only when that body
  also dropped the version ("Known limits", a body not checked), but
  the held check does not see this path. Every client in this repo
  sends the header; one from before version rows does not.
- **Rule 4 has no server check.** A program can publish any rows under
  a "latest" link; only the editor refuses.
- **Rule 2 on the body.** The server never parses a body, so a body that
  lists a version twice is stored; only its metadata is refused.
- **The whole-library Download bundle** (Settings → Sharing,
  `buildSeedBundle`) reads this browser's local store, not the adapter;
  in server mode that is not the server's library.
- **The in-app embed page's `?v=`** (`contexts/embed/components/
  EmbedPage.tsx`, the Export dialog's preview and thumbnail capture)
  draws whichever version of the bound data set it names, for that
  render: a version the visual does not hold joins its list for the
  render only. Rule 4 is not checked there; nothing is saved from it.

#### Known limits
- **Browser-local mode** has no checks between two tabs of one browser.
  There is no `refreshDataset` or `isDatasetSaved`, so
  `mutateDatasetBodyAtom` changes the copy in memory and the IndexedDB
  save replaces the whole data set: a second tab's older copy drops the
  versions the first added.
- **Visuals, folders, themes, fonts, published-link records and
  settings** are saved per item and unconditionally: the last write to
  an item wins (the server takes `If-Match` on a visual, but the editor
  sends none). Rule 5 keeps a read from turning that into deletes; it
  does not stop two people overwriting one chart.
- **A body that drops a held version and is not checked** lands: the
  server does not parse bodies, so it checks a body only against the
  removals of the save it names. That is a client that skips the
  version `DELETE`, or whose body does not name the save (an
  implementation of `StorageRequest` that drops the headers it is
  given, or a proxy that strips `x-vis-save` or `x-vis-removal-count`).
  The metadata write then keeps the held version's rows and logs it,
  but the body — what export, the whole-body fallback and an old client
  read — no longer has it, and the metadata no longer lists it, so a
  chart that holds it shows its data as missing. The rows stay on disk
  under `/versions/<vid>`, recoverable by hand.
- **A chart that takes a version up after the body that dropped it
  landed**, in the moment before that save's metadata (the version
  rows are written in between), loses the version: the removal was
  checked when the body was written, and the metadata write purges
  every version its save's accepted removals took out, without asking
  again. The body and the metadata no longer list it, so the chart
  shows its data as missing, and its rows are gone. (They used to be
  kept and logged; that also kept, and logged on every later metadata
  write, the rows of correctly removed versions whenever a chart with
  no list was on the data set.)
- **A save's accepted removals live ten minutes, in server memory.**
  They are claimed when the body `PUT` arrives, not when the upload
  ends, so a slow upload is not cut off; but a body `PUT` that starts
  more than ten minutes after its save's first `DELETE` (queued behind
  other uploads), or after a server restart, is refused (412) and its
  change made again from a fresh read, the removals asked again. Three
  in a row and the change is flagged "conflict", whose banner says
  someone else was saving the data set, though no one was. What the
  last body write took out (`LastBodyWrites`) is in memory too: after a
  restart between a body and its metadata, the versions that save
  removed are judged again by the metadata write, as any dropped
  version is, and one whose scoped flag is unknown counts as held by a
  chart with no list (kept, and logged).
- **A proxy that strips `ETag`** (or rewrites it into something that is
  not the server's tag) blocks every write to a stored data set: a read
  then carries no tag, so a change made from it names none and is
  refused (428), and a body `PUT`'s answer carries none, so its rows and
  metadata name none and are refused; every such save ends flagged.
  Before these checks, such writes went through unconditionally. (A
  proxy that only marks the tag weak is fine: the client sends it back
  in its strong form.)
- **A server rolled back** to the build before `GET /api/dataset-tags`
  answers that path 404 (one cheap request; it never sends the corpus),
  so the tab has no index tags, and a delete of a data set it never
  opened is refused ("untagged": the Data trash says this page could
  not check which copy is stored) until the server is current again.
  The same when the tags read fails for any other reason, until a
  reload reads them.
  That build also sends no `x-vis-dataset-meta`, so a save of this
  tab's whose answer was lost is not finished from a read; the next
  boot's index read repairs the missing metadata (§14).
- **A data set whose metadata is missing** (a save cut off after its
  body) can't be deleted while any published copy is pinned to a version
  no other data set accounts for (424), because the server cannot list
  that data set's versions without reading its body. A reload repairs
  the metadata and the delete works again.
- **Old-build tabs.** The data sets content version was not bumped when
  these checks arrived, so a tab still on the build before them passes
  the 409 check. What stops it is the 428: that build sent no `If-Match`
  on version rows, version deletes or data set deletes (nor a save id on
  version deletes: 400). Its body `PUT` still names
  the tag when it knows it, so it can land; its version requests are
  then refused, its metadata never follows, and the data set reads as
  un-hydrated until the next boot repairs it from that body (held rows
  kept, as above). A version that build removed is gone from the body.
- **The server can't see an unsaved draft**, in the deleting tab or any
  other. The deleting tab's own draft is guarded by the client check;
  another tab's unsaved draft is not guarded at all.
- **One server process.** The turns that make each compare-and-write one
  step are in memory (`inDatasetTurn`); two replicas over one data dir
  would break them (README: run exactly one replica).
- **A pin is matched on its version id alone**, across data sets (ids
  are unique within a library).
- **A data set content migration can run twice over one body.** The
  stamp is per collection, so a write-back pass that failed for some
  data sets (a dropped connection) runs again over all of them on the
  next read, one that left a data set behind (refused three times) runs
  again in the next session, and several tabs can run it at once. A step
  must leave a body already in the new shape as it is (`migrations.ts`
  asks for that): that is how a pass knows another tab already brought a
  data set forward, and a body it leaves unchanged is not sent again. A
  data set left behind cannot be opened in that session, and a step
  that removes a version a chart holds leaves its data set behind every
  session until the chart lets the version go.

---

### 2.5 Templates
A **template** is a visual's design with the data taken out: every
encoding slot, channel config, label, legend, data-label, annotation,
caption, data-table and theme setting, but no data set, no values pinned
to data, and no custom prose. It exists so a user who draws the same
complicated figure (a faceted multi-line chart with specific colors,
legend placement and labelling) for unrelated data sets can start from
the finished design instead of from scratch, and have the encodings
**snap** onto the new data set's fields.

**A template is a visual row.** It lives in the `visuals` collection with
`template` set (`TemplateMeta`, below), `datasetId: null`, and no
`createdAtVersionId`; `templateId` on an ordinary visual records the
template it was started from. Both fields are optional, so no
`VISUALS_VERSION` bump: a build that does not know them carries them
through untouched. Templates sit in the normal library folders, so
folders, drag-and-drop, Trash, duplicate, bulk Download and bundle
import/export all apply unchanged. The library's Visuals | Templates
toggle decides which show (its third option, Data, is §2.4a); cards, table rows and tree rows carry a
"Template" chip, and clicking a template starts a NEW visual from it
(`/editor/new?templateId=`) — it never opens in the editor as a chart,
the editor refuses to load one the way it refuses a trashed visual, a
template id in an embed is a missing visual, and Publish refuses it.
Templates share the visual name namespace. A template's thumbnail is
copied from the visual it was saved from and never recaptured (no data
set → nothing to draw).

**Saving one.** The editor's Save button is a split button for a
saved visual; its arrow ("More ways to save") opens a menu that starts
with the template items, grouped above a hairline: **Save as new
template** always, and **Save changes to this template** when there
is a template to update (below). A draft has no arrow — nothing is saved
to build a template from. **Save as new template** asks for a name and
a destination folder through the same dialog New uses. The name box
starts as "<visual name> template" (templates share the visual
namespace, so the bare name would always collide) and the folder list
starts on the visual's own folder. It always writes a separate template:
from a visual already tied to a template, that template is left as it
is (the item's hint says so, by name), and the visual is tied to the new
one from then on. A "Saved as template" / "Template updated" note shows
beside the button for a few seconds. The template body is built from
the SAME draft the autosave reads (`buildTemplateBody`,
`lib/templates/`), then:

- *Dropped* — everything bound to the data set or to its values: the
  data set binding, reshape and derived-variable configs (those are
  data-set versions now, §2.1b/§2.1c), per-visual field order, pinned
  category/level orders, facet panel order and the per-panel / per-row /
  per-column axis overrides and overall facet ranges, axis min/max and
  breaks, gridline breaks, mirrored-axis maxima, legend break values,
  gradient stop VALUES (the colors stay), dash ranges, annotations placed
  at data values, every annotation and data-label facet key, and the data
  table's column selection and alignment.
- *Kept* — per-category styling keyed by category value (hue colors,
  shape / pattern / opacity / saturation overrides, connection colors,
  facet-title colors): users' category vocabularies (payer types, years)
  tend to repeat across data sets, and an entry whose value never appears
  sits unused. Fonts, sizes, positions, the theme snapshot and `themeId`,
  field-type overrides, tooltip settings (custom HTML included) and
  data-label templates are kept with their `{Field}` tokens remapped on
  snap.
- *Replaced with placeholders* — custom prose: title → "Title",
  subtitle → "Subtitle", caption text and title-prefix text cleared, axis
  and legend titles back to automatic (the field name, so they read the
  NEW field names after the snap), text annotations dropped and the text
  on shape / line annotations cleared, and the written accessibility
  description set back to automatic (`accessibilityConfig.description:
  null`, §10d): it is prose about the source chart, so a chart made from
  the template describes itself from its own title and subtitle, and its
  published page says nothing of the chart the template came from.

`TemplateMeta` records `sourceFields` — every view field at save time
with its effective type and **data kind** — and `formatMemory`. Kinds
are dollar, percent, number, date, category, ordinal (effective type
plus the view-time dollar / percent cell hint, §2.1). Format memory is
keyed by format-bearing SURFACE (`axis:x|y|r|angle|chord`,
`legend:<channel>`, `labels:value`, `labels:value:<i>`) and, under it,
by kind: for each surface with a bound field and a non-Auto format, the
format string is filed under that field's kind. So a template saved from
a date-x / dollar-y chart knows one date format and one dollar format.

**Updating one.** The Save menu shows **Save changes to this
template**, under Save as new template, whenever the open visual came
from, or was last saved as, a template that still exists live and the
draft has its data set; its hint names the template. Without such a
template the item is not shown. There is no template button in the
header: updating a shared template is a deliberate menu pick, never the
button beside the title. It opens a dialog (titled **Update template
"<name>"**) listing what this visual would change in the template,
compared against the template AS IT IS NOW (templates are shared, so
nothing is snapshotted at start; if the template was saved after this
visual was started by someone else, a note says some differences may be
theirs). The comparison is section by section — the sidebar's own units:
Encodings, X axis, Y axis, Radial axis, Angle, Length, Size, Color,
Saturation/brightness/opacity, Shape & pattern, Connection, Facets,
Titles, Legend, Data labels, Tooltips and hover, Caption, Data table,
Annotations, Maps, Aesthetics & theme, Accessibility — each a checkbox
(all on) over the settings that differ, plus the formats it would learn
("Learns the percent format for the Y axis (.0%)"). Each setting is named
by its path in the SIDEBAR'S words, never a stored key ("Color ›
Variable" for a changed Color variable, "Gridlines › Color", "Font ›
X-axis title › Size"): a channel as the encoding shelf labels it, a
legend as the Legend panel does, a setting as its control is labelled
(`lib/templates/templateSettingNames.ts`); a setting with no control of
its own reads as its key in plain words, and a key that is the user's own
(a category value, a variable, a facet panel) prints as it is. The names
say what differs, not the old and new values. Before comparing, the template is renamed into
the visual's field names (same name, then former name, then whatever sits
in the same slot), and format strings are set aside, so a snap's renames
and per-kind formats never show as changes; custom prose was stripped by
the template build. The accessibility description is set aside on both
sides (`withoutDescription`): a visual's written description is never a
difference, and a template saved before descriptions were stripped is
not compared on its own. A visual that matches says so. Only sections
with a difference are listed.

Pushing applies the chosen sections (`applyTemplateUpdate`,
`lib/templates/templateDiff.ts`): each chosen slice replaces the
template's, except maps keyed by a CATEGORY VALUE (hue colors, per-value
shape / pattern / opacity overrides, facet-title colors…), which union —
the visual's entries win, the template's others stay, so a visual whose
data lacks "Other" doesn't forget its color. Format memory merges per
kind for the chosen sections' surfaces only: the same surface + kind is
overwritten, a new kind is added, other kinds stay. Push a visual made
from the template with percents on y and the template now formats both
dollars and percents on y. `sourceFields` become the visual's plus any
template field a kept section still references; id, name, folder and
creation time are kept; the thumbnail is refreshed from the visual. With
every section chosen this is a full update. No update writes a
description into a template, and any update — even one that leaves
Accessibility unchecked — drops one an older template still holds.

**Starting from one.** New visualization ▾ → **New from template…**
(unavailable until a template exists: the whole item fades, takes no
hover and does nothing when activated, the menu staying open; it stays
reachable by keyboard and its second line reads "No templates yet. Save
one from the editor's Save menu." — the same treatment, from the same
component, as the data set window's Combine with a template below)
opens a picker: on the
left "All templates" plus every folder whose subtree holds a template,
on the right the thumbnail cards; click selects, double-click / Enter /
"Use template" picks. Then the usual destination folder + name step runs,
titled "New from template: <name>" with the name box at "Untitled" (the
template's own name would collide), and the editor opens on
`/editor/new?templateId=` with the design loaded and every encoding slot
still naming the template's OLD fields. Its accessibility description
starts automatic, even from a template saved before templates stopped
carrying a written one (`applyTemplateToDraft` drops it, so no migration
is needed). The draft is
**template-pending**: a template id is set, no visual id, no data set.
Pending is derived from those three atoms plus "the template row still
exists live" — nothing new is persisted, and a reload re-applies the
template from the route. Autosave already waits for a data set, and Save
is disabled while pending ("Attach a data set first"), so a data-less
visual is never written. When
the editor already had a data set, the picker's "Use the current data
set" box passes it along and the snap happens immediately.

The other way in starts from the data: in the Data tab's data set
window (§2.4a), New visualization ▾ → **Combine with a template**
(unavailable in the same way until a template exists) opens the
same picker over the window. There the data set is already chosen, so
the picker has no "Use the current data set" box; in its place it reads
"Data set: <name>", with the version shown after the name ("sales · v2
· from “budget” · latest", as the window's Version picker writes it)
when the data set has more than one. A pick is followed by the same
folder + name step as above — one component, `NewVisualDetailsModal`,
serves the header and the window — and Start opens the editor on
`/editor/new?templateId=&datasetId=`, plus `&versionId=` as New
visualization passes it and `&folderId=` / `&name=` from the step, and
the snap happens immediately. The folder starts at the root there.
Cancelling the step returns to the window, which stays open underneath.

**The snap** happens the first time a data set binds to a pending draft
— upload, paste, dedupe hit on an identical upload, or `?datasetId=` on
the route — in one place (`bindDatasetToDraft`). Without a pending
template that bind wipes the encodings as it always has; with one it
runs `rebindTemplate`:

- Each template field is matched to at most one new field, most
  restrictive channel first (facet / shape / pattern / connection before
  hue before x / y), by the first tier with a candidate: same name or
  former name (`sourceNames`) with a compatible type → same kind → same
  type → a type that can be READ as the template's type (only
  categorical / ordinal targets, written as a type override) → any type
  every occupied channel accepts. Ties go to data-set order.
- The mapping is applied with the field-rename engine
  (`remapFieldsInConfigs`, all pairs at once so swaps don't collide), so
  every surface a rename reaches — encodings, data-label slots, per-field
  maps, `{Field}` tokens, tooltip fields — moves together. A template
  field with no match leaves its encoding slots EMPTY so the user sees
  what to fill; other stray references dangle harmlessly, as they already
  do.
- Type overrides survive only for categorical / ordinal targets that
  differ from the new field's inferred type.
- Format memory is applied last: a surface whose new field has a kind
  the template knows gets that format; an unknown kind gets Auto, which
  the dollar / percent hint defaults already handle. A date-x / dollar-y
  template on number-x / percent-y data therefore still draws, with
  Auto number ticks and Auto percent ticks.

The data-set id and the rebound configs land in the same callback, so
the undo baseline (§2.3) is the snapped state. A dismissible banner
above the chart then lists the mapping ("Date → Period, Spend → Rate;
Facet: no match — pick a field"); it survives the autosave's redirect to
`/editor/$id` and clears on dismiss, on New, or when another visual is
opened. If the template was deleted between picking it and attaching
data, the bind falls back to the plain wipe.

**Limits.** A template saved from a reshaped or derived-column data set
names those VIEW columns; the new data set has to be reshaped the same
way, or the slots match by type to whatever is there. A reload on
`/editor/new?templateId=` before data is attached re-applies the
template and loses pre-snap tweaks — the draft is unsaved by design.

## 3. Encoding shelves & channels

### 3.1 The shelves
The Encodings section lists 19 channels, each accepting a field via
dropdown. The shelves are ordered intuitively for constructing a
visualization, with position encodings first (including faceting,
which is a type of position encoding), color (hue), etc. Settings
relevant to each encoding live behind a toggle on its row. Only
variables applicable to a given encoding appear in the dropdown — for
example, a quantitative variable cannot be assigned to pattern.

### 3.2 The channels
- **x, y** — position
- **r** — radial distance from center (radar / spider charts)
- **facet** — small multiples grid (single-variable wrap: titles above
  each panel, user-set rows × columns)
- **facetRow, facetCol** — two-variable facet grid (data-determined
  rows × cols, row and column header strips). The sidebar shows ONE
  "Facet" row over all three: its dropdown lists the fields plus
  **Two variables…**, which opens the row's options panel, whose first
  block is a **Row** picker and a **Column** picker
  writing `facetRow` /
  `facetCol`; picking a field writes `facet`. The row keeps the wrap
  channel and the pair exclusive (`lib/facetEncoding.ts`), so they are
  never mapped together. Choosing Two variables… with a variable mapped
  moves it to Rows (the chart stays faceted, now with a row strip,
  while Columns waits); with nothing mapped the panel shows only the
  pickers until a side is picked (`facetPairOpenAtom`, session UI
  state); a half-filled pair is a row-only / column-only grid. The
  stored shape is unchanged — saved visuals, templates,
  examples and chart specs keep their three keys; a saved row-only /
  column-only visual opens in two-variable mode with one side filled.
- **hue** — fill color (UI label: "Color")
- **outlineHue** — outline/stroke color (UI label: "Outline color");
  coexists with hue since fill and outline are independent color
  dimensions. Surfaced inside the Color panel rather than as its own
  shelf row, but it's a first-class channel with its own legend section.
- **length** — bar/area height (the "measure" for aggregated charts)
  or the length of a segment (vector field chart)
- **connection** — joins points sharing a value into a polyline or
  area
- **interval** — a span on the MEASURE axis at each mark, from values
  the data already has (a confidence interval, a range, quartiles,
  open / close): nothing is computed, one row is one mark. The row,
  right after Connection, is ONE dropdown over two stored shapes:
  - a single quantitative variable (`encodings.interval`) means "that
    amount either side of the measure value" — the interval runs from
    the measure position minus its value to plus it (a negative cell
    counts as its size). So the variables are listed only while a
    quantitative measure position is mapped, and never the measure
    itself nor — on a scatter, numbers on both axes — the other
    position's variable, the one the intervals are laid out along
    (`intervalSingleOptions`; a ± amount is a distance on the measure
    axis, and "Two variables…" still offers both). One picked earlier
    stays listed — after its measure is unmapped, its type changed, or
    when it is mapped to a position — so it shows and can be cleared;
    one on a position keeps drawing.
  - **Two variables…** stores ordered **From / To** pairs
    (`channelConfigs.interval.pairs`, at most 3) and opens the row's
    options panel (§4.4b) on one empty pair. Each pair runs from one
    variable's value to the other's, in the order given — never
    sorted, because Segment and Ticks read From → To. Pairs need no
    measure position: `x + interval` alone draws floating ranges.
  The row reads "Two variables…" while any pair is stored. The two
  shapes are exclusive (`lib/intervalEncoding.ts`): picking a
  variable clears the pairs, Two variables… clears the variable, and
  removing the last pair returns the row to "— none —". Quantitative
  variables only.
  The **measure axis** is the one the intervals run along: with both
  positions mapped, Y when Y is quantitative (both quantitative
  included), else X when X is, else none; with one position mapped,
  the OTHER axis — it has no variable, and the intervals give it its
  values (§5.2); the mapped position is then the category axis.
  Intervals draw on point and line charts (scatter mode, the
  `canvas.intervals` trait); elsewhere they are inert and the panel
  says why.
- **opacity** — transparency
- **area** — bubble size or other shape size (UI label: "Size"; the
  stored channel id stays `area`)
- **shape** — point glyph (circle, square, triangle, etc.)
- **angle** — pie wedge size or an alternative to position in a radial
  chart (the spokes on a radar chart are an angle encoding)
- **saturation, brightness** — color variants (combine with hue)
- **pattern** — SVG fill pattern on shapes OR line-dash style on lines

Some channels conflict: length shadows size and shape where it turns
the marks into line segments (see §4.1 for where it does not); `r` conflicts
with `x` / `y` (polar vs cartesian position) and with `length` (a
radar places marks by r and draws no segment length, so Length is
de-emphasized while R is mapped and mapping it pops the override
dialog). (The `text`
channel was retired from the UI when the Data Labels section was
introduced, but is retained as a legacy channel for back-compat: the
renderer still honors `encodings.text.field`, and tile-heatmap
detection treats it as an alternative to `hue`.)

### 3.3 Chart mode is emergent
The chart mode is computed from which channels are mapped:

| Encoding combination | Chart type |
|---|---|
| `x + y` | Scatter (or violin / box plot if toggled) |
| `x + y + connection` | Line chart (toggle to area swaps y → length) |
| `x + y + length` | Line-segment scatterplot (default) — or, with Length → **Draw as: Bars**, a bar + marks **combo** (see below) |
| `x + y + length + angle` | Vector field |
| categorical `x + y + interval` | Points with error bars (Interval → **Draw as**: Box, Bars, Segment, Ticks — see "Intervals" below) |
| `x + y + connection + interval` | Line with a shaded band; two or three pairs nest into a fan chart |
| `x + interval` (pairs, no y) | Floating range bars — or a dumbbell (Segment), a candlestick (Box, with a direction on Color) or OHLC (Ticks) |
| `x + y + area` | Bubble chart |
| categorical/ordinal `x + y + hue` (no glyph channels; Opacity, Saturation, Brightness and Pattern are not glyph channels — the cells take them) | Tile heatmap |
| `x + length` (hue optional) | Bars-x (stacked when hue added) |
| `y + length` (hue optional) | Bars-y (stacked when hue added) |
| quantitative `x`, histogram toggle (no length) | Histogram (bars-x, count per bin) |
| quantitative `y`, histogram toggle (no length) | Histogram (bars-y, count per bin) |
| quantitative `x + y`, hue = "Point count" | Hexbin (points binned to hex cells, colored by count) |
| `x + length + connection` | Area chart (areas-x) |
| `y + length + connection` | Area chart (areas-y) |
| `x + y + length`, Length "Draw as" = Bars | Combo (combo-x / combo-y): bars of `length` plus the other position variable as marks on the same measure axis — a line when `connection` is mapped |
| `angle` | Pie (single centered) |
| `x + angle` | Pies-x (grid along x) |
| `y + angle` | Pies-y (grid along y) |
| `r + angle` (no x/y) | Radar / spider chart |
| `area` (no x/y/r/angle/length, not geographic) | Structure layout, flat (packed circles by default; treemap / sunburst / chord / sankey via the Layout picker) |
| `connection + area` (no x/y, not geographic) | Structure layout, grouped / nested / flow (packed circles / treemap / sunburst / chord / sankey) |
| geographic coords, `connection` (region key; no x/y, no area) | Geo choropleth (region fill) |
| geographic coords, `connection + area` (no x/y) | Geo symbols (bubble map; area → bubble size at region centroids) |
| geographic coords, `x + y` (x=lon, y=lat) | Geo points (dot map) |

The three geo modes reuse existing channels (no new geographic
channels); geographic rendering is gated by the chart-wide MapConfig
(`coordSystem: "geographic"`), set via the "Maps" sidebar section.

**Bar + marks combo.** `x + y + length` has two readings, and the
Length panel's **Draw as** toggle (`LengthConfig.render`) picks one.
The default, *Segments*, is the line-segment scatter above. *Bars*
makes Length draw bars exactly as `x + length` would, and the OTHER
position variable draws as scatter marks on the bars' measure axis —
joined into a polyline per Connection value when `connection` is
mapped (the classic bar + line chart, on ONE axis; there is no dual
axis). The measure axis auto-fits to cover both the bars and the marks
(faceted shared axes and the layout solver fold the marks in the same
way). Which way the bars run follows the position variables' types:
vertical bars (`combo-x`, x = category, y as marks) unless y reads as a
category and x is the lone quantitative position, which gives the
horizontal twin (`combo-y`). Both quantitative falls to vertical. The
combo modes are members of the bar family (bar gap, stack / group
modes, bar data-label placements, the Length legend hidden) and declare
scatter's line / glyph / mark roles for the marks layer, so the
Connection panel's line styling, the Line color / opacity slots, the
Default shape and the Size panel's default point size all apply to it.
The marks' points take their LINE's color, not the bars' Color
mapping: the Color panel's **Point fill** slot (`comboPointFill`,
§4.1) leads with *Auto* = the Line color (its mapping, else its single
color), and can vary by a variable or take a single color of its own.
Size and Shape can be MAPPED alongside Length here: Length is the bars'
measure and the marks are ordinary points, so the conflict that holds on
a scatter (where Length turns the marks into segments) does not
(`channelsConflictIn` / `isComboShape`). Data labels annotate EITHER layer per label: under Position
and alignment every label gets a **Show on** choice — *Bars* or
*Line* (*Points* without a Connection) — defaulting by the variables
the label shows (the position variable drawn as marks, the Connection
field, the Line / Point fill slot fields → the line; anything else →
the bars) and stored in `DataLabelsConfig.fieldLayers` (§9). The
option appears only for that signature — plain bars and lone segments
never show it.
When no MapConfig is active the geo modes never fire.

**Intervals.** The Interval channel (§3.2) adds no chart mode:
`x + interval`, `x + y + interval` and `x + y + connection + interval`
all stay in scatter mode (the one mode declaring `canvas.intervals`),
and the intervals are a layer of its marks. In any other mode
(bars, areas, a combo, pies, …) they are inert. What they draw is the
Interval panel's **Draw as** (§4.4b), and the ORDER of the intervals —
each one's STORED position — gives each one its role (`intervalRoles`;
an interval that draws nothing keeps its position, so the ones after it
never move up a role):

| Draw as | 1st interval | 2nd | 3rd |
|---|---|---|---|
| Band (Connection mapped) | the band (two or more: the inner band) | an outer band | an outer band |
| Error bars | one: a bar with caps; two or more: a thick bar, no caps | a thin bar with caps | a thin bar with caps |
| Box | the box | the whiskers | not drawn |
| Bars | a bar from From to To | a bar | a bar |
| Segment | a segment with a point at each end, From and To (a dumbbell) | the same | the same |
| Ticks | From ticks left, To ticks right (open / close) | the line between (high / low) | not drawn |

With Connection mapped every interval is a band: one shape per
Connection series, ordered along the category axis, the outer bands
drawn first so nested ones read darker in the middle (a fan chart).
The line follows its band's order: where the categories run down Y (a
horizontal chart) it joins its points down the categories rather than
left to right by their measure, so it never zigzags across the band —
its "Show points" first / last and "Apply pattern to range" go along Y
too (`lineOrderAxis`). Every other line, interval or not, runs left to
right. On a chart with intervals, "Show points" counts first / last in
the line axis's DATA order — the first category, the smallest number,
the earliest date, whichever way the pixels run
(`connectionSampleKey`, through `scaleDataDirection`) — the order the
interval data labels' First / Last follow, so on a horizontal band chart
whose dates run UP the Y axis the shown last point is the latest date,
the same point its "Last" label marks. A chart without intervals keeps
pixel order (left to right, top to bottom).
Without it the choices are Error bars, Box and Bars, plus Segment once a
From / To pair is complete and Ticks once the FIRST TWO are — its open /
close ticks are the 1st interval and its high–low line the 2nd, so with
either missing the drawing isn't OHLC (a single ± variable has no From
and To, so it never offers them). Untouched, intervals draw
as error bars with both positions mapped, else as bars; a stored pick
that stops fitting draws as that default again, and a stored pick is
ignored under Connection. Every Draw as is styled by the intervals' own
two parts (§4): the **Interval fill** paints the bodies (a band, a bar,
a box) and the **Interval line** the strokes (error bars and their
caps, a Segment's line, the Ticks, a box's outline, whiskers and
median, a bar's outline), so switching Draw as keeps their colors; the
points keep theirs. A thick error bar is 2.5 × the Interval line's
thickness (its dash stretched to match). The Interval line's thickness
and its dash can each vary by a variable, read off each mark's own row
(Size → Interval line, Pattern → Interval line); its dash can be
windowed to a range of the category axis and its gaps filled (Pattern
→ Interval line, §4.2), and its free ends — error bars', ticks' — take
the Interval panel's Line cap (§4.4b). Every part can also
tell the intervals themselves apart — "Intervals", below. Under Box the measure position draws as each box's median
line and the points are not drawn, nor offered in the menus that
style points ("Options belong to the part", below); every other Draw
as keeps the points. Interval marks sit at the category's centre — jitter never
moves them — and several rows on one category overlap, as points do.
Only complete intervals draw (a pair missing a side, or a row with a
blank or non-numeric end, draws nothing for that interval; a blank is
never 0), at most three. A side that is no longer a quantitative
variable — its type was changed after it was picked, or its field is
gone — counts as missing: the pair draws nothing while the stored pair
is kept as it is, so changing the type back draws it again. The single ±
variable is held to the same rule: no longer quantitative, it draws
nothing, the Interval panel says so in the pair's words ("Pick a
quantitative variable to draw the interval…"), and the pick is kept.
Whether an interval draws is answered once (`intervalInertReason` /
`resolveIntervalPlan`), so everything keyed to it follows: the Interval
fill / line items in the menus, the legends, the "<measure> low / high"
label values and tooltip rows, the changed dots and the measure axis's
reach. A pair that
draws nothing keeps its role's slot and its role draws nothing: with a
box's 1st interval missing (or blank in a row) there is no body, and the
2nd stays the whiskers — drawn as one stem from cap to cap with the
median line across it, rather than the whiskers turning into a box; the
Ticks' 2nd alone draws its line, error bars' 2nd and 3rd stay thin bars
with caps (one drawn alone is the single bar). Recipes: categorical `x + y` + a ± variable is
points with error bars; `x + y` + quartile pairs drawn as Box is a box
plot from precomputed statistics; `x` + open / close and low / high
pairs drawn as Box, with a direction variable on Color, is a
candlestick, and Ticks makes it OHLC; `x` + one pair drawn as Segment
is a dumbbell from two columns; `x` + one pair left on Bars is range
bars; `x + y + connection` + nested pairs is a fan chart. The Quickstart
bar builds each recipe in one click when the data holds such a summary,
the pairs in their slots (§3.4, "Already summarised data").

Data labels on intervals are ordinary data labels (§6.5): a label
showing an interval variable — or one of the ± variable's bounds,
offered as "<measure> low" / "<measure> high" — sits at that value,
placed against its own end by the bars' Placement pair; every other
label stays on the point; on `x + interval` labels need only the
category row. A label shows the value it was asked to show: one at an
interval's end draws in every row where that end has a value, even a row
whose interval is skipped (its other end blank — no mark draws there, the
label still does); one showing only variables of intervals that draw
nothing anywhere draws nowhere — never on the point.

**Each interval is a unit you encode by: "Intervals".** With two or
three pairs, each interval — a fan chart's inner and outer band, a thick
and a thin error bar, a box's body and its whiskers, the Ticks' open /
close ticks and their high–low line, two bars or segments — can take a
look of its own. Every "Vary by" of the intervals' two parts offers one
more entry after the variables, the derived variable **"Intervals"**
(`lib/intervalsVariable.ts`): Color, Opacity, Saturation and Brightness
→ Interval fill and Interval line, Pattern → Interval fill (its pattern)
and Interval line (its dash), and Size → Interval line (its thickness).
Its LEVELS are the intervals that draw that part, in stored order, named
from the data: the pair's variables, "los_q1 – los_q3", "ci_low –
ci_high" (display only, never stored). It is offered only while two or
more intervals draw the part — with one there is nothing to tell apart —
so a box's fill never offers it (only its body has a fill), and its line
does (body and whiskers). Each level takes its own pick through the same
per-value controls a categorical variable gets there: a palette and a
color per level, an opacity, a saturation or brightness level, a
pattern (with ink, scale and rotation) or a dash per level, a thickness
per level; there are no interval controls of their own, in the Interval
panel or anywhere. Every Draw as honors it: nested bands each in their
own color, opacity and pattern; a thick and a thin error bar each at
their own thickness and color; a box's body (outline and median) apart
from its whiskers; the Ticks' ticks apart from their line. A thickness
per interval REPLACES the role factor: the thick error bar's 2.5 × is
just its level's untouched thickness (shown as that level's value until
edited, and following the Draw as), and a box's median stays 1.5 × its
body's line. Untouched charts draw exactly as before. Stored as a
structured marker — `measureSource: "intervals"` on the part's color /
opacity / saturation / brightness slot, `intervalFieldSource` /
`intervalLineFieldSource` on the pattern config,
`intervalLineWidthMeasureSource` on the shape config — with the part's
field null; per-level picks are keyed by the interval's SLOT, its
position in the pairs ("0", "1", "2"), in the part's usual per-value
map. A slot is the identity the panel already gives an interval
("Interval 2 · Whiskers"), not a user value, so nothing is joined from
the two names: renaming either variable changes only the shown name;
editing a side keeps the interval's picks (it is still Interval N);
removing an interval drops its picks and moves the ones after it up a
slot with their interval, as a settings patch that rewrites the pairs
does (`intervalPairMoves`). A pick that stops applying (fewer than two
intervals draw the part) is kept, stays listed so it shows and can be
cleared, draws as unmapped, and its control says why in one line. A
legend explains it (§8).

**A band varies only by what is constant along its series.** A band is
one shape per Connection series per interval, so it can take one color,
opacity, level or pattern for the whole series and never one that
changes along the line. Its Interval fill "Vary by"s (Color, Opacity,
Saturation, Brightness, Pattern) list only "Intervals" and the variables
with one value within every series — the Connection variable, or
anything constant per series — the way a flow diagram's parts list only
the columns with one value per node (`lib/bandVaryBy.ts`). A pick that
does change along a series (chosen while the chart was another shape)
stays listed so it can be cleared, and draws as every multi-row mark
does, off the series' FIRST row (§4: a line, an area, a violin / box) —
as the band always drew — so its per-level rows list only the levels a
band actually takes, under a line saying why.

**A Segment's ends.** Each end of a segment is a point, drawn exactly as
the chart's points are (glyph, size, fill, outline, every variable the
row's point reads), so untouched the two ends look alike; the segment's
line between them is the Interval line. To tell the ends apart, every
control that can vary a point by a variable offers one more entry while
the intervals draw as Segment: the derived variable **"Interval ends"**
(`lib/intervalEnds.ts`), listed after the fields like Point count. That
is the Color, Opacity, Size, Shape, Saturation and Brightness rows (and
each one's Fill "Vary by"), the Color menu's **Point outline** "Vary
by" (the outline's color), and the Point outline's own "Vary by" under
Opacity, Saturation, Brightness and Size (its opacity, saturation,
brightness and thickness). Pattern and Angle don't offer it — the ends
draw no pattern tile and no rotation — nor do the Interval line's
parts (the segment's line, not its ends), Draw order or the data
labels. Its LEVELS are the variables at the ends: one pair `wait_2019`
→ `wait_2024` gives "wait_2019" and "wait_2024", From then To; two or
three pairs give every distinct variable once, in pair order. It
behaves as a categorical variable (a palette and a color per level, a
glyph per level, custom glyphs included, an opacity, level or
thickness per level) and as an ordinal one on Size (the first level
smallest, a size per level), through the same per-value controls a
variable gets, and draws the usual legend: one section titled
"Interval ends" listing the variables, combined across Color, the
outline's color, Opacity, Shape, Size, Saturation and Brightness like
any shared variable, its entries hovering the ends of their variable
— and the data labels sitting at those ends (§6.5) — (the outline's own
opacity, saturation, brightness and thickness decode there too, as for a
real variable: drawn around those swatches, else a section of their own
titled "Interval ends" — §8). It styles ONLY the end glyphs: the
line stays the Interval line, the chart's other points draw as if it
were unmapped, and a row or part mapped to a real variable keeps
styling both ends by the row (Color on a variable with Shape on
Interval ends is fine). Stored as a structured marker,
`measureSource: "intervalEnds"` — on the row's encoding, on the point
outline's opacity / saturation / brightness slot
(`opacitySlots.border`, `saturationSlots.outline`,
`brightnessSlots.outline`), or as `shape.outlineWidthMeasureSource` —
with the field null, never a field name; per-level picks are keyed by
the variable's name, as a category's are, and follow it through a
rename or a template rebind. While no Segment draws (Draw as changed,
the pair removed), the pick stays listed so the control shows it and
can clear it, the ends draw as if it were unmapped, and the control
says why in one line. Each end hovers as its row does (the row's
tooltip).

Geography levels: US States, US Counties, US ZIP/ZCTA, and World
Countries are all implemented. The level's `"auto"` setting detects
the best-matching level by scoring the connection field's values
against each level's lookup table (ties and no-match fall back to
states; the dot map, which has no connection field, always
auto-resolves to states). The Geography level dropdown shows what Auto
resolved to ("Auto (US Counties)"); an explicit pick always wins.
County joins accept 5-digit FIPS codes (unpadded tolerated) and
state-qualified names ("Washington County, TX"); bare county names
that repeat across states — or the six within-state city/county name
pairs, unless suffixed "city" — deliberately stay unmatched rather
than guessing.

Country joins accept ISO 3166-1 codes in all three forms (alpha-2,
alpha-3, numeric) and names — and names join through an alias table
(`lib/geo/countryNames.ts`) as well as the atlas's own feature names,
because world-atlas renders SHORT forms ("Dem. Rep. Congo", "Central
African Rep.", "S. Sudan") while real CSVs carry full names
("Democratic Republic of the Congo") and common variants ("USA",
"UK", "Republic of Korea", "Russian Federation", "Czech Republic",
"Ivory Coast", "Burma", "Swaziland", "East Timor", "The Gambia",
World Bank forms like "Congo, Dem. Rep."). Every alias maps to
exactly ONE country — the two Congos can never cross-join, and
genuinely ambiguous forms (bare "Korea") are deliberately absent, so
they stay unmatched rather than guessing (same policy as county
names). The alias table doubles as the display source for the data
labels' "Full country name" format (§6.5).

ZIP/ZCTA is special in one way: its boundary data (~33k polygons,
8.6MB even aggressively simplified — no us-atlas equivalent exists)
does NOT ship in the default build. The level is fully plumbed
against a topology seam (`lib/geo/zctaTopology.ts`), and a build opts
in by generating the asset: `pnpm zcta` writes
`public/geo/zcta-500k.json` from the public Census source, Vite copies
it into `dist/` as a SIDECAR file, and the app fetches it the first
time a visual uses the level — never at boot, and never inlined into
the single-file `index.html` (which is also why a `file://` build
can't use it: a local page can't fetch a sibling). Alternatively a
host registers a runtime source via `setZctaTopologyLoader`. Without a
source the Maps section explains that ZIP/ZCTA data isn't available;
with one, ZCTAs join by 5-digit code under the dedicated "ZIP code"
region key (never FIPS — the two 5-digit families must not cross-join),
with numeric columns that lost leading zeros left-padded to 5 and
ZIP+4 values matched by their 5-digit prefix. Auto level detection
considers zcta last (states > counties > countries > zcta), and only
loads the heavy table when a source exists, the cheaper levels scored
poorly, and the column even looks ZIP-like (mostly 3–5-digit
numerics).

Points outside the projection: Albers USA (the default for US
geography levels) is US-only — it projects anything outside the US (and
its Alaska/Hawaii insets) to null, so such marks simply don't draw.
When that drops at least one mark, the Maps section shows a hint under
the Projection control — "N of M points fall outside the mapped area
and aren't shown" (dot map rows with a usable lon/lat; "regions" on
the bubble map, whose joined-region centroids can only drop under an
explicitly chosen Albers USA) — and, when Albers USA is the resolved
projection, names the fix (choose Natural Earth or Mercator). The hint
hides when nothing dropped, and under a focus region (focus forces a
world projection; marks panned out of a focus box are deliberate
framing, not lost data). Rows whose lon/lat can't parse never count —
they can't draw under any projection. Counting lives in
`useGeoOutsideCount` / `lib/geo/outsideProjection.ts`, which mirror
the renderers' skip logic exactly.

Missing data on the choropleth: a region with no usable measure value
paints with the **no-data fill** color (Maps section), whether the
region is entirely absent from the dataset (no row joins) or its row's
measure cell is blank/NA — both read as "no data" and look identical.
"Fill regions with no data" is ON by default; turning it off omits
every region that would paint as no-data — regions absent from the
dataset AND matched rows whose measure is blank/NA alike (a row whose
own pattern-channel category paints it still draws: that's an
encoding, not missing data; with no measure mapped there is no
"missing data", so every joined region draws). One predicate,
`matchedRowIsNoData` in `lib/geo/geoMarkStyle.ts`, decides "paints as
no-data" for the fill, the skip, and the auto frame below, so they
can't disagree. The toggle is honored under any focus too, so a
focused viewport with the toggle off shows just the data regions.

**Framing follows what's drawn.** "Whole map (auto)", the Focus
default, fits the projection to the level's whole geometry while every
region draws, and to just the regions drawn once the toggle is off —
joined AND carrying a usable value, so a Washington-only county
dataset, or a whole-US template with values only for Washington,
fills the panel with Washington instead of sitting in the corner of an
otherwise empty US. There is no
"one region" special case: two states frame two states, fifty frame
the US. The matched set is resolved over the whole dataset, so every
panel of a facet grid shares one frame; when nothing joins, auto falls
back to the whole geometry. Switching to Custom (and "Reset view")
seeds from that same data frame, padded a little, so Custom starts
from the view on screen (`useAutoFitViewport`); a short note under the
Focus control says the map is framing just the data regions and how to
get the whole map back. Only the choropleth's toggle affects framing —
the bubble and dot maps always frame the whole geometry.

The **world-countries backdrop** (neighboring countries drawn in the
no-data fill behind a non-world geography level) appears only when the
user's CHOSEN projection is a world projection (Natural Earth or
Mercator). Focusing — a named region or Custom (drag to center) —
internally forces a world projection so Albers USA can pan, but that
never adds the backdrop: an Albers-USA states map custom-zoomed stays
US-only (no Canada appearing). The backdrop is no-data paint, so each
map gates it on its own no-data toggle: the choropleth hides it when
"Fill regions with no data" is off (a Washington county map under
Mercator shows no purple Canada), the bubble and dot maps when "Show
basemap" is off.

An optional **no-data pattern** (chip picker under the no-data fill,
sharing the pattern channel's palette, plus an ink color that appears
once a pattern is picked) overlays those same no-data regions —
unmatched regions and blank/NA-measure rows — with the pattern drawn
over the no-data fill. It does NOT apply when no measure is mapped at
all (every region is "no measure" there, not "missing data"), and a
region whose row carries a pattern-channel category keeps that
encoding's pattern instead. The bubble map's region basemap paints the
same way; the world backdrop stays solid. The chips start on the
"No-data pattern" label's line and wrap under the first chip
(`LabeledChipRow`, the same row the Pattern menu's pickers use).
After the built-ins come the chart's **custom patterns** and the
Pattern menu's **"+"** chip, which opens the same upload editor (a
black-and-white SVG, PNG or JPEG; its help leaves out "Use Scale",
since the no-data pattern has no Scale box). Custom patterns are one
list per chart, `channelConfigs.pattern.customPatterns`, shared with
every fill picker in the Pattern menu: an upload from either place is
a pick in both, and the no-data pick stores the pattern's index from
`CUSTOM_PATTERN_BASE` in the existing `mapConfig.noDataPattern` (no
new field, no version bump). The map's no-data `<pattern>` def passes
that index to `PatternTile` like any mark's custom pick, so the upload
tiles the no-data regions at its ×1 size (32 px), over the no-data
fill and in the no-data ink. Deleting a custom pattern (the × on its
chip, in either place, or a settings patch that empties its slot)
drops every pick of it, the no-data pick included, which goes back to
None (`removeCustomPattern` + `removeCustomPatternFromMap`,
`lib/customPatternSlots.ts`).

Geo marks support the **pattern** channel with the same semantics as
the cartesian renderers (per-category palette cycling, per-value
overrides / "None", hue-paired inks): choropleth region fills, dot-map
dots, and bubble-map bubbles (over their point-fill slot color) all
swap their fill for the pattern paint when the mark's row carries a
pattern category (`lib/geo/geoMarkStyle.ts` — `resolveGeoPatternDef`).

Geo measure fills also run through **saturation / brightness**
modulation, on the same anchored levels and the same
mapped-but-unresolvable → channel default fallback as everywhere else
(`resolveGeoFill` composes `resolveRowModulation`, the per-row helper
`resolveMarkAesthetics` uses). So a choropleth with hue on one
variable and brightness on another shades WITHIN each hue category,
matching what its legend shows. The modulation applies to whatever the
measure resolved to — a hue color, the opacity-only base fill, or (with
no measure mapped) the no-data fill for matched rows. Un-joined regions
never modulate: they stay on the flat no-data paint. Pattern-ink lookup
still keys on the PRE-modulation color.

Data labels on maps anchor to REGIONS via the Data Labels section's
**Geography** row (which replaces its X/Y position rows in geo modes) —
see §6.5.

**Hierarchy layouts** (packed circles, treemap, sunburst) reuse
existing channels the same way the geo modes do: `area` supplies each
row's size, and `connection` is the hierarchy key (which container
each row nests in — hidden from the legend, like the choropleth's
region key). All three are different arrangements of the SAME
mapping, so encodings can't distinguish them — the **Layout picker**
in the Connection panel's Structure section
(`connection.hierarchyLayout`, default packed circles; the two FLOW
layouts below share the same picker) gates mode detection the way the
histogram toggle gates bars. Everything below
(ID column auto-detection, derived variables, per-value editors)
applies to all three layouts; treemap rect areas and sunburst arc
spans are proportional to values by construction, so the Scale-by
option is packed-circles-only. Circle sizing follows the
Size row's **Scale by** option (`AreaConfig.sizeBy`, see §4.3):
"Area" (the default) keeps circle AREAS proportional to values —
radius ∝ √value, the only mode where a group circle reads as the sum
of its children; "Diameter" makes the radius grow linearly with the
value, exaggerating differences on narrow-range data. The Size
panel's min/max pixel range doesn't apply in packed mode (the layout
computes radii), so the panel shows only the Scale-by choice there.
The size legend follows suit: in packed mode its swatch radii render
the chart's TRUE proportions (zero-anchored value^exponent scaled to
the maxRadius budget) instead of the min→max px stretch — so a
narrow value range shows honestly similar legend circles rather than
promising differences the chart doesn't draw. It remains hideable
per-channel in the Legend section like any other.
The expected data shape is an edge list (`Parent,Child,Value`, one row
per node). Recursive nesting comes from the **ID column** — a
connection value matching another row's ID nests inside that row's
circle, to any depth. By default the ID column is **auto-detected**:
the column whose values overlap the connection field's values
(`inferHierarchyIdField` — e.g. `Child`, because `Watermelon` appears
in both Parent and Child). When nothing overlaps, rows nest ONE level
under their connection value (pure two-level data). The Connection
panel's Structure section can override Auto with an explicit column or
"None — group one level" (the `HIERARCHY_ID_NONE` sentinel). Tree semantics live in `lib/buildHierarchy.ts`
(shared with future treemap / sunburst layouts): parents that never
appear as an ID become implicit containers (that's how top-level
groups arise), a value on an internal node is ignored (a parent circle
sizes from its descendants and can't be smaller than them), rows with
blank/unparseable values are dropped like unsizable `area` marks,
duplicate IDs sum, and parent cycles are cut rather than crashing.
`connection + area` with no x/y under geographic coords is still the
bubble map — packed circles stand down when a MapConfig is active.

**Flow layouts** (chord, sankey) read the SAME signature as a directed
graph instead of a tree: each row is one edge, `connection` = the flow
SOURCE, the **"Flow to"** column in the Structure section = the TARGET
(`connection.flowTargetField`), and `area` = the flow's weight (ribbon
/ link thickness — proportional by construction, so like treemap /
sunburst the Size panel shows an explanatory note instead of the px
range, and the size legend reads linearly, width ∝ value). The target
column **auto-detects** like the hierarchy ID column: the column whose
values overlap the connection field's (`Stop` when connection maps
`Start` over a shared city namespace), falling back to the first
categorical column when nothing overlaps (bipartite flows like
Country → Product). A **⇄ Swap direction** button exchanges source and
target in one click (it materializes the Auto-resolved target as the
explicit pick — there is no "reversed Auto" state — so a second click
swaps back; disabled while no target resolves). Duplicate
(source, target) rows sum; rows with blank endpoints or unparseable
values drop, like unsizable `area` marks (`lib/buildFlowGraph.ts`).
**Chord** renders the full edge list — self-loops and two-way pairs
included — as a ring of node arcs joined by directed ribbons colored
by their source node. **Sankey** requires an acyclic graph, so it
drops self-loops and then breaks cycles greedily (keep edges in
descending value order, drop any that would close a directed cycle —
big flows survive, small back-edges drop) and says so in a small muted
in-plot notice ("N flows hidden to break cycles"); multi-level columns
emerge from edge chains automatically. Mapping **hue to either
endpoint column** means "color by node": one categorical scale over
the UNION of both endpoint columns (first-appearance order, full
dataset rows), so a node that only ever appears as a destination keeps
a stable palette slot in every facet panel — and the hue legend, the
Color panel's swatch list, and the Pattern panel's category rows all
list that same union in the same order (anything else would show a
different palette slot than the drawn arc). Mapping **pattern to
either endpoint column** likewise means "pattern by node" over the
same union: node arcs / rects fill with the node's pattern tile
(background = the node's drawn color — its hue color when hue is also
on the nodes, else the default fill), and ribbons / links take
their SOURCE node's tile. Node and ribbon opacity are two flow-only
slots in the **Opacity menu** — **Node fill** (default 1) and **Ribbon
fill** (default 0.45), level-only (flow marks aggregate rows, so a per-row
field mapping is ill-defined) — and the Fill subsection hides in flow
modes because no flow mark reads the overall opacity. Hue on a NON-endpoint column (and
mapped saturation / brightness / opacity) is inert in flow modes —
edges aggregate multiple rows, so row-backed aesthetics are ambiguous
and marks keep the default fill; the legend still lists such fields
(known gap — the legend section is drawn from the mapping, not from
what the flow renderer actually consumed). Flows have no
nesting, so the hierarchy-derived variables (Top-level group / Nesting
depth) are NOT offered in flow modes. The flat signature (`area` with
no connection) under a flow layout has no edges to draw — the canvas
stays empty and the Structure section's hint says to map a source
column.

**Flow node labels** (the labels beside chord arcs / sankey rects) are
styled from the **Data Labels** section (§6.5) — nothing about them
lives under Labels. Old visuals that styled them through the retired
Labels → "Node titles" section keep their look: that styling folds into
the visual's Data Labels config on intake (see §6.5).

**Chord ring axis** — Connection panel → **Show axis** (chord layout
only; checkbox, off by default): graduated value tick marks around the
ring showing each node's flow total (d3's classic chord group ticks —
every group shares ONE step so the ring reads as a single scale).
Enabling it reveals **Ticks / Tick labels / Spine** subheaders
mirroring the x / y position panels: *Ticks* = **Count** (target tick
marks around the FULL ring, default 100 — the axis is continuous, so
it takes a count like the continuous x / y axes, never the categorical
"Tick every" stride; the step snaps to a nice round flow value and
each node gets ticks proportional to its total) + tick-mark color /
thickness / length; *Tick labels* = the shared **Label format** control
(same preset dropdown + custom d3-format spec as the x / y Tick labels
section; Auto = SI-prefixed calibrated to the step, fixed decimals for
fractional steps) + **Label every** Nth tick (default 5th; each
group's graduation starts at 0 from its start angle) + the shared
tick-label font editor (unset fields inherit the base text font);
*Spine* = the thin arc drawn along each group's outer edge
(theme POLAR spine color / thickness — the circular analogue of an
axis line). Tick labels read radially outward and flip 180° past 6 o'clock
so they never render upside-down; the Tick labels **Make all tick labels
vertical** toggle (off by default) instead keeps every label upright in
screen space, centered just past its tick mark. The ring shrinks to
reserve the axis's radial extent (tick length + deepest label — the
widest label when radial, the label box's projection onto the tick
direction when vertical), and the node labels move outside the tick
labels. State lives in `connection.chordAxis`;
`lib/chordAxis.ts` owns the tick math (a derived step that would emit
>200 ticks in one group re-derives so the main thread stays
responsive).

The tree layouts support the **pattern** channel two ways, mirroring
the color chain: a FIELD patterns row-backed marks — packed-circle
leaves, treemap tiles, and sunburst arcs (leaves AND named containers,
the same row-backed rule as the outline chain; implicit containers
keep the wash, unpatterned) — while the DERIVED sources ("Top-level
group" / "Nesting depth", offered in the Pattern shelf dropdown like
the other styling channels) resolve from tree position, so any styled
mark patterns, implicit containers included when a derived color
styles them. The pattern tile's background is the mark's drawn fill
(whether or not a field hue or a derived source varies it); ink
pairing keys on the pre-modulation color per the palette-ink invariant
(`useHierarchyScaffold.makeStyleResolvers` → `patternFor`). The
Pattern panel lists the derived categories (group names / "Level N"
rows) with the same auto-cycled glyph defaults the marks draw.

All derived-scale domains — marks, labels, and the sidebar panels —
come from ONE recipe: the full dataset's tree in insertion order
(`topLevelGroupNames` / `hierarchyDepthLevels`), never the laid-out
nodes. The layout sorts siblings by value and holds only the facet
subset, so a layout-derived domain would shuffle palette / pattern
slots between facet panels and away from the sidebar's override
swatches.

Packed circles also add **hierarchy-derived variables** (the
`measureSource` mechanism histograms use for Count/Density, §4.1), so
styling by structure never needs denormalized Root/Depth columns. Two
derived variables — **"Top-level group"** (`"rootGroup"`: the circle's
OUTERMOST ancestor, categorical) and **"Nesting depth"** (`"depth"`:
the circle's level, 1 = top-level, quantitative) — appear as options
in the PRIMARY encoding dropdowns (and the panels' mirrored "Vary by"
selects) for five channels: **Fill color, Fill opacity, Saturation,
Brightness, and Pattern**. Offered only in packed mode with a mapped
connection (no groups → nothing to derive). Per channel:

Both derived variables are DISCRETE on every channel (Nesting depth is
ordinal — never a gradient), so each offers a per-value editor:

- Fill color: one override swatch per group / per level, over the
  palette. Ordinal color (including Nesting depth) offers the theme's
  ordinal palettes first AND the categorical palettes — an ordered
  variable with few levels often wants distinct hues over a ramp; the
  chosen palette's colors snapshot into `ordinalPalette` either way.
  A derived Fill color gets a **Color legend** exactly like a field
  would: a discrete section titled "Top-level group" / "Nesting depth"
  over the same tree-order domain the marks are scaled on (so swatch
  slots match the circles/arcs and the panel's override swatches),
  shown by default and toggled under Legends → "Legends shown" → Color.
  Hovering an entry highlights that group / level's marks.
- Fill opacity: one 0–1 value per group / per level
  (`OpacityConfig.overrides`); unset values spread evenly.
- Saturation / Brightness: one 0–1 value per group / per level
  (`SaturationConfig.overrides` / `BrightnessConfig.overrides`,
  consulted only by the packed renderer); unset values keep the even
  min→max spread (Min = the outermost level), so the fade remains the
  zero-config default and any level can be pinned individually.
- Pattern: one auto-cycled fill-pattern glyph per group / per level
  (`PatternConfig.overrides` per-category picker in the Pattern
  panel, categories = group names / "Level N" rows). Resolved from
  tree position, so any STYLED mark patterns — implicit containers
  included when a derived color styles them.

Every derived channel decodes in the legend, not only Fill color: the
Opacity, Saturation, Brightness and Pattern rows varied by Top-level
group / Nesting depth draw the same kind of section over the same
domain, and channels on ONE derived variable combine into one section of
composed swatches, as channels sharing a field do ("Combine legends with
same variables" off: one section each). Each has its channel's "Legends
shown" toggle and legend-title row; hovering an entry highlights that
group / level's marks.

When any derived variable drives Fill color, containers join the
scale (replacing the gray wash) at the SAME opacity resolution as
every other circle — there is no automatic container translucency;
distinguishing nested levels (depth-driven opacity / brightness /
saturation, or nothing) is the user's choice. Derived variables are
mutually exclusive with a field on the same channel (picking one
clears the other).

**Hexbins** are the scatter analogue of the histogram's derived
measure: when x and y are both quantitative, the Fill color dropdowns
(shelf and panel "Vary by") offer a derived **"Point count"** variable
(`measureSource: "hexCount"` — distinct from the histogram's
`"count"`). Picking it IS the mode switch — no toggle: points bin onto
a pointy-top hex lattice and each occupied cell renders as one hexagon
colored through the normal quantitative hue gradient over
`[0, maxCount]`, with a matching gradient legend section titled "Point
count". Binning happens in DATA space (ggplot2 `geom_hex` style), on a
normalized grid over the axes' domains: counts depend only on the data
and the bin count, so they are stable across canvas resizes, facet
panels, and exports, and the legend computes its domain from data
alone. The trade-off is that hexagons stretch to the plot's aspect
ratio (the lattice still tiles exactly). The **Bins** input in the
Color panel (default 20) sets the target hexagon columns across x;
user-pinned axis bounds crop points outside the domain before binning.
Losing the gating (unmapping x/y, or a type change) falls back to
scatter — the dangling "Point count" selection stays visible in the
dropdown so it can be cleared, and re-establishing the gating restores
the hexbins. When faceted, each panel bins its own rows over the
shared axis domains (cells align across panels), but each panel's
color scale spans its own max count — a known divergence from the
single legend ramp. (The histogram measure used to share this
divergence; it now colors every panel over one global domain — see
§3.3's histogram note.)

Modes are resolved in precedence order (first match wins); scatter is
the always-true fallback. Tile requires **both** axes to be
categorical/ordinal and **no** glyph-implying channel (length, angle,
shape, area, opacity, connection) — mapping any of those drops it back
to scatter. The histogram rows are driven by a per-axis toggle in the
channel config, not by an encoding; the renderer bins the quantitative
axis and counts rows per bin. When Fill color / Fill opacity vary by
the bins' derived measure (Count / Density), the color scale is
GLOBAL: one `[0, max]` domain shared by every facet panel and the
legend ramp, where `max` is the largest per-panel bin (bin edges from
the pooled rows, density shares per panel) — so equal counts read as
equal colors across panels, the tallest bar anywhere hits the ramp's
high end, and a bar's color always matches where its value falls on
the legend. The measure AXIS still follows the facet share modes
independently; the color domain deliberately does not
(`histogramMeasureColorDomain` is the single seam).

All of the above can be faceted across a categorical or ordinal
variable. Hue can be replaced or combined with opacity, saturation,
brightness, or pattern.

### 3.4 Quickstart bar
The icon bar sits above the encoding shelves in its own collapsible
purple panel titled **Quickstart charts (optional)**, open by default.
The box and the "(optional)" label are deliberate: an unlabeled grid of
chart-type icons reads as a required chart picker, and users were
choosing one every time before adjusting. With a data set loaded and no
encodings mapped, the editor canvas says so: "Assign variables to visual
elements in the Encodings section, or use a Quickstart chart to get
started." The hint is editor-only (`EditorCanvasContext`), so embeds,
exports and thumbnails never show it.

The bar gives one-click scaffolds for
each chart family (bar, combo, range bars, scatter, error bars, hexbin,
dumbbell, line, line with band, area, pie, radar, violin, candlestick,
density curve, tile, map, packed circles, treemap, sunburst, sankey,
chord) — every registered chart mode has a button, and so does each
chart the Interval channel draws that no other button makes ("Already
summarised data", below). The buttons keep to the bar's grid; at the
sidebar's default width the 22 sit in three rows (9, 9, 4).
Each icon cycles through random *variations* (e.g., bars → vertical →
grouped → stacked → horizontal). The scaffold assigns
eligible fields automatically and optionally drops in a hue encoding
for free if a spare categorical field is available. On point-mark
families (scatter, line, violin) the showcase fill also adds size and
sometimes shape. The quick-start never maps pattern, opacity,
brightness or saturation — those are left for the user to add. Each variation
declares which channels need which field types; a chart-type button is
greyed out if the dataset can't satisfy any variation. Quickstart is a
starting point only — not a recommendation system.

Some variations seed a channel with a field ANOTHER channel already
got instead of picking fresh (`hueFrom` / `connectionFrom`). The
**Dumbbell** icon's variations (horizontal, then vertical) map the
category axis, a quantitative value axis, hue, shape, and area, and
use `connectionFrom` pointed at the category axis: connection carries
the category-axis field so each category's endpoints (rows split by
the hue field) connect to each other — a freshly-picked connection
field would link points across categories and render a line chart
instead.

The **Combo** icon scaffolds the bar + marks combo (§3.3): a
categorical x, a quantitative Length (the bars) and a quantitative y
(the marks), with a categorical connection for the line in the "Bars
and line" and "Horizontal bars and line" variations and none in "Bars
and points". Its `lengthAsBars` knob writes the Length panel's Draw as
= Bars; every other variation that maps Length clears a leftover
opt-in, so a bar / area / segment scaffold after a combo renders as its
own family. Like bars, it gets no showcase fill beyond hue (shape and
area conflict with Length).

The **Density curve** icon scaffolds a single quantitative field on x
with nothing on the opposite axis (the density axis is implied), and
turns on the standalone KDE curve — the same
`distributionOverlay.showDensityCurve` config the manual Distribution
→ "Density" segment writes, so the sidebar reflects and controls the
scaffolded chart exactly as if the user had built it by hand. It also
stamps the axis's shared histogram config (histogram off — the two
displays are mutually exclusive — and `densityFill` per variation).
Its two variations are the stroked curve and the filled one ("Fill
under curve" on). No hue: the lone curve has nothing to color per
category, and the underlying points render only as the optional rug,
so opportunistic extras stay off.

The **Map** icon is value-driven, not type-driven: the dataset's rows
are sampled (`lib/geo/detectGeoFields.ts`) for columns that join a
states or countries lookup table (names, USPS/ISO codes, FIPS — with
all-integer columns additionally requiring a geographic field name),
and for latitude/longitude column pairs (by name, with values in
coordinate range). Its variations are Choropleth (region → connection,
measure → hue), Bubble map (region → connection, measure → area), and
Dot map (longitude → x, latitude → y); each is satisfiable only when
the matching geographic fields were detected, and the icon greys out
when none were. A map scaffold installs a fresh geographic MapConfig
at the detected geography level; scaffolding any non-map family turns
a leftover geographic coord system off (other map settings are kept).

The **hierarchy / flow icons** scaffold the shared structure signature
(quantitative → `area`, categorical → `connection`) and select their
layout via `connection.hierarchyLayout` (pack / treemap / sunburst /
sankey). The tree scaffolds seed hue with the derived **Top-level
group** source (canonical hierarchy coloring); the sankey scaffold
points hue at the source column so nodes color over the endpoint
union, and is satisfiable only when a SECOND categorical remains for
the auto-detected flow target (the target detector never picks the
source column itself). None of the four roll opportunistic extras —
their hue is variation-seeded, and random pattern/shape fields
wouldn't land on anything these renderers draw.

**Already summarised data.** A data set can hold a summary rather than
the rows it summarises: a median with its quartiles per category, a mean
with a confidence interval, a ± margin, one measure in two years, a
day's open / high / low / close. Like the Map icon, the bar finds these
from the data (`lib/intervalSummaries.ts`, `detectIntervalSummaries`),
never from field types alone — by NAMES OR VALUES: a column's name
proposes a summary, and so do values alone, so neither a name the rules
don't know nor a data error the chart would help find blocks a button.
Only quantitative columns take part.

*By names.* Once the names propose a summary, no value vetoes it. A
column's name, split on `_`, `-`, `.`, spaces and
camelCase, gives it a role: a center (median, mean, estimate, … or a
column named exactly like the family's stem: `yhat` beside
`yhat_lower`), a ranked lower / upper (min / max, q1 / q3, p10 / p90,
pct25, 25th — a lower pairs only with its mirror), an unranked lower /
upper (lower / upper, lwr / upr, lb / ub, lcl / ucl anywhere in the
name; low / high only as its LAST word, so `rate_low` but never
`low_income_pct`), a ± spread (margin, se, sd, err, … as the last
word), two time points (a year: `wait_2019`; pre / post, before /
after, start / end, baseline / followup, prior / current) or market
data (open, high, low, close). Neutral words (ci, conf, interval,
bound, limit, range) and confidence levels (`lower_80` with
`upper_80`) don't split a family. Columns pair only within one stem
(`los_q1` with `los_q3`, never with `wait_2019`); bare names (p25,
ci_low) attach to any center. The button lights up from the names, and
a row whose values break the order the names promise — a low above its
high, a center outside its interval, a q1 above its q3, an open or close
outside low–high, an inner pair outside an outer one; two time points
may cross anyway — is a data error the chart draws as it is, not a
reason to grey the button. A From above its To spans the same values
either way round (an error bar, a bar, a box body look as usual; the
tooltip shows the cells as they are), so what shows is the break across
columns: a point or a median line outside its bar or box, a whisker cap
inside the box, a candle's body past its wick, an OHLC tick off its
line, a band that twists where its ends cross. Values only arrange what
the names found and guard what isn't order: a summary needs at least
three rows holding all of a pair's (or the two time points', or the
OHLC's) columns, a blank skipping its row. A part of a summary that
can't be used is left out rather than taking the rest down with it:
open / high / low / close that can't draw a candlestick (too few rows
hold all four, mixed units) claim nothing, so low → high is still
offered as a plain range (Range bars, the two-column dumbbell); a usable
set claims all four, so its low / high make no range of their own and
Range bars stays greyed on clean price data. Nested pairs sort inner first
(at most three): ranked pairs by their names alone (p25–p75 inside
p10–p90, q1–q3 inside min–max, whatever the rows say), unranked ones by
their typical (median) width, then their level (80 inside 95, none
outermost), then field order. The center is the one of the same stem,
then a median for percentile pairs and a mean or estimate for limits and
± columns, then the one inside the inner pair on the most rows; still
tied, there is no center. The columns of one summary share one $ / %
format and typical values within 100× of each other — pairs that don't
are no summary, while a center that doesn't go with its pairs (or ties
with another) is left out and the pairs stay a summary WITHOUT a center,
so the buttons that need none (Range bars, the two-column dumbbell)
still draw them — and a ± column is
never negative and smaller than its center — not an order: the chart
draws ± its size, so a negative one would look right and hide the error,
and a signed `…_error` column is a residual, not a margin. Business words are guarded: q1–q4 side by side are quarters
(q1 / q3 count as quartiles only beside a min, max or median), and a
stem with two or more siblings ending in other words (`sales_ne`,
`sales_sw`) is a category, so `sales_se` is no standard error by name
(nor are its siblings given any role), and "pm" beside "am" is a time
of day. The sibling rule only declines a role: its columns are left
role-less, and the values below judge them like any other.

*By values alone* (`valueSummaries`), over the quantitative columns the
names left: no role, in no summary the names found (names win), not
spoken for by the quarters or am / pm guards above, and not named as something else — an id or
code (`id`, `code`, `zip`, `fips`, `key`, `index`), a coordinate
(`lat`, `lon`), or a year (named so, or whole numbers 1800–2200). A name
the rules merely don't know never blocks (`banda_inf`, `col_a`), and
neither do look-alike names: three or more columns one word apart
(`pct_white`, `pct_black`, `pct_other`; `commercial_rate`,
`medicare_rate`, `medicaid_rate`) are left to their values, and if they
keep one order on every row they are a summary — an accepted false
positive (one measure per category, read as a range). A role word the
sibling rule declines is role-less too: `banda_est` (`est` is an
estimate) beside `banda_inf` and `banda_sup` gets no role by name, so
the values find the estimate inside its bands (Error bars), and
`sales_ne` / `sales_sw` / `sales_se` are no mean ± se by name but a
range if their values keep one order on every row (accepted). Here the
values are the only evidence, so they must
keep ONE order on EVERY row — zero exceptions, strictly on at least one
row, at least three rows holding them (two copies of one column are no
pair) — share one $ / % format and typical values within 100×, and never
mix a rate (named or formatted so) with a count (named so, or whole
numbers). By their count, low → high: two columns are a range (Range
bars; the two-column dumbbell); three a center inside a range (Error
bars; Line with band over a date or year with a series); four two nested
ranges; five min / q1 / median / q3 / max (a box); six three nested
ranges and seven a center inside three. Two columns bracketing two that
cross (lo ≤ {o, c} ≤ hi on every row, o and c each above the other
somewhere) are open / high / low / close — the first of the crossing two
in field order is the open — and the candlestick's up / down column is
found as below. More than seven columns in one order are a cascade (a
P&L's lines), not a summary, and take every column in order with them.
Several groups can qualify: the largest goes first, then — between
groups of one size — one whose names share a first or last word, then
the one spanning the fewest columns, then field order; its columns leave
the pool and the next group is found, so groups never share a column.
Order alone finds "summaries" where there are none — many unrelated
pairs of measures sit one below the other on every row (profit below
sales, units below profit) — an accepted risk in favour of never
blocking a summary: a summary found from the values never wins a reading
over one the names found, and on the buttons with ordinary readings
(Violin / box plot, Dumbbell chart) it comes after them in the cycle,
never first.

A candlestick's direction is an existing two-valued column that matches
"close above open" on every row — strict, since it only picks Color and
without one the chart is an OHLC; the bar never creates one. Where a
summary sits: a field that picks out one row per value (no blank, no
repeat) is a category axis; a date, an ordinal or a year-like number
(whole numbers 1800–2200 named year / fy / …) is a time axis; a time
field that, with a series column, picks out one row draws a line per
series. Detection reads only names until one proposes a role or two
columns are left for the values, then parses each matched column once
(plain loops; the row count stops at three, widths and typical values
read a sample); the values path compares at most 60 columns on an even
sample of 1,000 rows first and reads a whole column only for a pair the
sample leaves in order — in a `useMemo` like the Map's.

What a summary draws goes through the Interval channel (§3.3),
written by the Interval row's own edits (`withIntervalSummary`: "Two
variables…", each pair's From and To, "+ Add interval", Draw as), so
the pairs are always in the right slots — the box first and the
whiskers second, the inner band first — and the scaffold never adds a
random size, shape or color. Four buttons exist only for summarised
data and are greyed out, with their reason in the tooltip, until it
holds one ("Needs open, high, low and close columns, one row per
date."). The reasons say what the data needs, never what to name it
("Needs a center column between a lower and an upper column (or with a
± column), one row per category."):

| Button | Its cycle | Maps |
|---|---|---|
| **Range bars** | Range bars, then horizontal | A low / high (or min / max) pair with NO center — none named, one left out, or two columns in one order — one row per category: the category on X, the pair (the outermost one) as the interval, Y empty, drawn as bars (the untouched Draw as). |
| **Error bars** | Points with error bars, then horizontal | A center with a CI, else a ± column, else nested percentiles (a thick inner bar, thin outer ones), one row per category: the category on X, the center on Y. |
| **Line with band** | Line with band, then horizontal | A center with one to three nested bands (percentiles, else limits, else a ± column) over a date or year, with a series column that picks out one row with it: time on X, the center on Y, the series on Connection and Color. |
| **Candlestick chart** | Candlestick, OHLC, then their horizontal twins | Open / high / low / close per date: the date on X, open → close the 1st interval, low → high the 2nd. Candlestick draws as Box with the up / down column on Color; without one only OHLC (Ticks) is offered, and the button stays on. |

A chart another button already makes gets no second button: its button
draws the summary too, as one more stop in its cycle, with no new name
or icon. **Violin / box plot** draws a box from summary values (a
box-shaped summary — a median with a quartile pair — and a field that
picks out one row per category): the category on X and Color, the
median on Y as each box's line, the quartiles the box and the
outermost pair the whiskers, Draw as Box; then horizontal.
**Dumbbell chart** draws a dumbbell from two columns (two time columns
of one name, else a low / high pair with no center, one row per
categorical value): the category on Y, the pair as one Segment per
row, earlier → later by name, and the derived "Interval ends" on Color
so a legend tells the ends apart; then vertical. Which reading comes
FIRST when both it and the ordinary variations can be drawn
(`intervalReadingLeads`, deterministic):

- **Violin / box plot**: the summary box always leads. It is drawable
  only with a field that picks out one row per value, and over such a
  field a computed box or violin is one point each. The computed Violin
  / Box plot variations follow it in the cycle.
- **Dumbbell chart**: the two-column dumbbell leads when its pair is
  one measure at two time points (`wait_2019` → `wait_2024`, named so),
  or when the ordinary dumbbell has nothing to connect (no categorical
  or ordinal column holds a value on two or more rows). A low / high
  pair beside a genuine long-form series follows the ordinary
  dumbbells.
- On both, a summary found from the values alone never leads: the
  ordinary variations come first and it follows them.

On data with no summary every button behaves exactly as before, and
every ordinary variation still drops the previous chart's intervals.

---

## 4. Per-channel customization (sidebar panels)

**Options belong to the part, not the chart.** A chart is made of
parts — the points' fill and outline, a line, the area or polygon under
it, bars, slices, cells, regions, and the overlays drawn over them. Every
options menu lists the parts it styles as subsections, and the same three
rules hold in all of them (`lib/markParts.ts`):

1. **A control shows only when the part it styles is drawn.** What a chart
   draws now is one question with one answer (`drawnParts`): point
   markers, glyphs that take a shape and turn, line segments, an outline,
   a connecting line, stems, a rug. It is read from the mode's declared
   traits (`canvas.*Role`, never a list of chart types) and the settings
   that switch a part on. So:
   - **Connection** shows the line's smoothing and cap only once a line
     is drawn (a scatter draws none until Connection is mapped). "Connect
     points to axis" needs marks to connect, and "Fill area under line"
     is not offered on a bar + line combo, which cannot fill under its
     line.
   - **Size** shows the point's size only where point markers are drawn:
     not on bars, slices, cells, regions, a density curve, line segments,
     or a line whose points are switched off (Connection → Show points);
     and one thickness section per stroke the chart draws, no more (see
     "Every thickness is under Size" below).
   - **Shape** shows the glyph pickers only where glyphs are drawn.
   - **Angle** shows the unmapped angle only where marks turn (glyphs and
     line segments).
   - **Color / Opacity** show the Rug only while a rug is drawn ("Show
     rug" beside a histogram or density curve), and no outline part for
     line segments, which have none.
   - **Pattern** shows a dash's follow-on options — "Apply pattern to
     range", "Fill dash gaps" and the gap colors — only once a dash can
     draw (a default dash or custom pattern picked, or a Pattern variable
     mapped: `lib/lineDashState.ts`), and a category's Ink color, Scale
     and Rotate only once that category has a pattern. With a solid line
     there are no gaps to fill and nothing for a range to window. The
     regression line's own range row follows the same rule, and so do
     the Interval line's range and gap fill (a dash picked, or a level's
     dash while it varies by a variable — `intervalLineDashInEffect`).
   - **Interval** shows its Line cap only where the Interval line has
     free ends (error bars, ticks — `intervalLineCapShown`; §4.4b).
   - **Intervals** (§3.3, §4.4b) add their two parts to Color, Opacity,
     Saturation, Brightness, Pattern and Size, each only while it is
     drawn: the **Interval fill** while they draw a body (a band, bars,
     a box) — Color, Opacity, Saturation, Brightness and Pattern — and
     the **Interval line** while they draw a stroke (every Draw as but
     the band) — Color, Opacity, Saturation, Brightness, its dash under
     Pattern and its thickness under Size. Intervals drawn as a **Box** also hide the
     points — each box's median line stands in for them — so, as on the
     pure density curve, the marks are not drawn: Color, Opacity,
     Saturation, Brightness, Size and Pattern drop the points' parts
     (Point fill, Point outline, the point size, the points' own pattern
     picks) and Shape and Angle have no glyph to set; the Interval fill
     and line that style the boxes stay. So does every Draw as with
     **nothing on the measure axis** (`x + interval`): a point needs a
     value on each axis, so the intervals draw alone and the points'
     parts go too (and with Connection mapped there is no Line to join
     them) — except under **Segment**, whose two ends ARE points and
     keep the point items that style them — color, size, shape, outline
     (`intervalKeepsPoints`, lib/intervals) — but not the points' own
     Pattern picks or the unmapped Angle, since the ends draw no pattern
     tile and no rotation, nor stems (`DrawnParts.endsOnly`). Every
     other Draw as keeps the points. This is asked of the intervals as
     they draw, field types included (`resolveIntervalPlan`), so
     intervals that draw nothing keep the points' parts and list no
     interval ones. An interval Box is never the **computed violin /
     box overlay**: its Violin / box fill and outline items (Color,
     Opacity, Saturation, Brightness, Pattern, Size) are listed exactly
     while that overlay draws (`violinOverlayDrawn`, through
     `resolveComputedOverlay`, lib/computedOverlay) — the axis's
     Distribution → Violin or Box switched on for the VALUE axis of a
     strip plot (a categorical or ordinal variable on the other axis),
     or for a lone quantitative position with no intervals drawing.
     Neither the Draw as nor the Interval panel's Width (which writes
     only the axis's width scale) switches it on, and a switch stored
     where nothing draws it — the category axis, two numeric axes, a
     bar chart — lists nothing. An interval **Box replaces** the
     computed overlay on its own measure axis
     (`intervalBoxReplacesOverlay`): a box per row from the data's own
     statistics stands in for the computed one — which on summary data,
     one row per category, is a zero-height line hidden under it — so
     while the intervals draw as Box that axis's violin / box draws
     nothing (nor its "Mark mean") and its Violin / box items are not
     offered; the renderer, the menus and the data table ask the same
     gate. The stored switch is left as it is — the axis panel keeps it,
     says under it that the intervals replace it, and stands its own
     options down (Show points, Mark mean, Box width — the Interval
     panel's Width is that number — and the links to its items) — so it
     returns when the interval Box goes. Beside any other Draw as, both
     draw and both sets are listed, each styling its own marks.
   Where a row has nothing to offer, its panel says so in one line ("This
   chart draws no points, so there is no point size to set.") rather than
   showing a control that does nothing. The rows themselves always stay:
   mapping a variable to one is how the chart type changes.
2. **A part is always named for its mark**, never a bare "Fill" or
   "Outline": **Point fill / Point outline** (scatter, line chart, radar,
   dot map), **Bar fill / Bar outline** (bars, histogram bins, a combo's
   bars), **Slice fill / Slice outline** (pies, sunburst), **Cell fill /
   Cell outline** (heatmap, hexbin, treemap), **Region fill / Region
   outline** (choropleth, a bubble map's regions), **Circle …** (packed
   circles), **Node fill / Node outline** and **Ribbon fill** (chord,
   sankey). The connecting line is the **Line** on every chart that draws
   one — a line chart's, an area's edge, a radar polygon's outline — and
   what it encloses is the **Area fill** or **Polygon fill**. Line
   segments are one stroke, the **Segment**. The intervals' bodies are the
   **Interval fill** and their strokes the **Interval line**, whatever
   they draw as. Each mode declares its mark
   (`canvas.mark`), and `markPartTitles` builds the titles from it.
3. **The parts come in one order in every menu** (`PART_ORDER`): the
   marks that are bodies (fill, then outline); then the line, what it
   encloses and the points on it (Line, Area fill / Polygon fill, Point
   fill, Point outline); then the overlays (Stem, Interval fill and
   Interval line, Regression line, Confidence interval, Violin / box fill
   and outline, Density curve fill and outline, Rug). A line chart reads Line · Point fill · Point
   outline in Color, Opacity, Saturation, Brightness and Pattern alike; a
   combo reads Bar fill · Bar outline · Line · Point fill.

**Each part is drawn by one piece of code, so an option reaches every chart
that has the part.** A dead control was nearly always a renderer that
assembled a part by hand and read a different subset of its options. Two
resolvers now own the two parts every body shares:

- **The marks' own outline** — `lib/markOutline.ts`. Its color (a matching
  outline color rule, else the Outline "Vary by" variable, else the one
  outline color), shaded by the outline's Saturation and Brightness, at
  the outline's Opacity (a level or "Vary by"). Points, bars, slices,
  heatmap and hex cells, treemap / sunburst / packed-circle nodes, flow
  nodes and ribbons, map regions and map points all draw their outline
  through it. Before, pies ignored the Outline variable, cells and nodes
  ignored the outline's opacity, and only scatter and radar read its
  saturation and brightness.
- **A body's fill** — `resolveLayerColor` (`lib/resolveLayerColor.ts`):
  Color and its rules, then Saturation / Brightness, Pattern and Opacity.
  Bars, slices and area layers always used it; **heatmap and hex cells now
  do too**, so Opacity, Saturation, Brightness and Pattern work on them,
  with "Vary by". A bar is split into segments by those channels; a cell
  is not, so each channel takes the cell's COMBINED value — the mean of a
  numeric variable over the cell's rows, the most common level of a
  discrete one (`lib/combinedGroupValues.ts`), the rule a heatmap's Color
  always followed. Flow nodes take Saturation / Brightness the same way,
  and map regions and points take the Opacity level, an Opacity variable
  beside a Color one, and the default pattern. The **default pattern**
  (Pattern with no variable mapped) tiles every body: bars, slices, cells,
  treemap / sunburst / packed-circle marks, flow nodes (and so their
  ribbons), map regions and points.

A chart with a SECOND set of marks gives them the same targets in every
menu, not in Color alone. A bubble map's bubbles sit over its regions: the
regions are the Region fill / Region outline, and the bubbles have their
own **Point fill** and **Point outline** in Color, Opacity, Saturation and
Brightness (`geoPointFill` / `geoPointStroke` in each menu's targets).
Untouched, the bubbles draw fully opaque and unshaded, as before. A bar +
line combo's points sit over its bars the same way: their **Point fill**
(`comboPointFill`) is in Color, Opacity, Saturation and Brightness.
Untouched, the points keep the bars' opacity (what they drew at before
the target existed); once the Point fill's opacity is set — a level or
"Vary by" — the points take it and the bars keep their own.

A **dot map** is the mirror image: its points are the marks (Point fill /
Point outline are the Color mapping and the marks' outline) and the
geography behind them is the second set — the **Region fill** and
**Region outline**, listed first in Color, Opacity, Saturation and
Brightness (`geoRegionFill` / `geoRegionStroke`), with the outline's
thickness under Size → Region outline (`shape.regionOutlineWidth`). The
regions carry no data on a dot map, so each takes one value; in Color the
selector offers just *Auto* and a single color. Untouched they draw as
they always did — the map's region color (Map → Region fill), outlined in
the points' outline color at the points' thickness — and *Auto* says so.
One outline color and one thickness used to drive both the dots and the
map polygons, so neither could be set without the other.

**The overlays are parts too.** The Stem, the Regression line and its
Confidence interval, the Density curve's fill and outline, and the Rug
are listed in Color, Opacity, Saturation and Brightness alike, each only
while it is drawn. The Stem ("Connect points to axis") is listed
wherever stems can be drawn — a scatter or line chart, and the points of
a bar + line combo — exactly where Size lists its thickness; a chart that
cannot draw stems lists none, whatever a leftover switch says. Saturation and Brightness shade whatever color the
overlay resolved to (its own, or the one *Auto* follows), through the
same resolver the marks use (`slotModulationResolver`).

**Every menu lists every part, or says why not.** The four menus that
list parts — Color, Opacity, Saturation, Brightness — are checked against
each other on every chart type (`lib/markParts.test.ts`): a part one of
them offers and another does not is a failure, unless the gap is written
down with its reason in `PART_EXCEPTIONS` (`lib/markParts.ts`). There is
one: a flow diagram's **Ribbon fill** is in Opacity only. A ribbon takes
its source node's fill — color, saturation and brightness alike — so it
reads as belonging to the node it leaves; only its opacity is its own.

A mark built from many rows (a bar segment, a slice, a cell, a density
curve, a regression line) resolves a per-part "Vary by" off its FIRST
row. A flow node is not a row at all: it
is read as one whose endpoint columns both hold its name, so "Vary by" an
endpoint column works by node (as Color does) and any other column falls
back to the part's single level. So on a flow diagram each part's "Vary
by" lists only the two endpoint columns (`useVaryByFieldFilter`), plus
whatever is already picked so it can be cleared; everywhere else it lists
every variable the channel accepts.

**Every thickness is under Size.** The Size row answers "how big?" for
the whole mark and "how thick?" for each of its strokes. It leads with
the **Point** section (**Circle** on packed circles) — one **Size**, or
the mapped variable's Scale by / Min / Max — and then lists one section
per stroke the chart draws, in the menus' one order, each holding that
stroke's **Thickness** (`sizeSections`, lib/markParts;
`SizeThicknessSections.tsx`):

| Section | Stroke | Stored as |
|---|---|---|
| *Mark* outline — Point outline, Bar outline, Slice outline, Cell outline, Region outline, Node outline, Circle outline | the marks' own outline | `shape.outlineWidth` (+ `outlineWidthField` / `outlineWidthByValue`) |
| Line | the connecting line: a line chart's, an area's edge, a radar polygon's outline | `connection.thickness` |
| Stem | the stems from each mark to an axis; untouched, the line's thickness | `connection.stemThickness` |
| Density curve outline | the density curve's line (2 px until set) | `shape.densityCurveOutlineWidth` |
| Segment | line segments (Length on a scatter) | `length.segmentThickness` |
| Interval line | the intervals' strokes (§4.4b): error bars (the thick bar 2.5 × it), a Segment's line, the Ticks, a box's outline, whiskers and median (the median 1.5 × it), a bar's outline; untouched, the theme's Interval Line / Outline thickness (Settings → Themes → Intervals), else 3 px for error bars, segments and ticks and 1 px for a box or a bar — what each drew at before | `shape.intervalLineWidth` (+ `intervalLineWidthField` / `intervalLineWidthByValue`) |
| Violin / box outline | the computed violin / box overlay's strokes: the violin outline and every box stroke (listed only while that overlay draws — never for an interval Box, whose strokes are the Interval line) | `shape.distributionOutlineWidth` |
| Regression line | the fitted line | `x.regression.strokeWidth` |
| Region outline (dot map) | the geography behind the points; untouched, the points' thickness | `shape.regionOutlineWidth` |

A stroke that used to borrow another's thickness (the stems the line's, a
dot map's regions the points') still does until it is given its own: its
section shows the borrowed value, says what it is following, and its
reset goes back to following. The Interval line likewise shows its Draw
as's default until it is given its own, which it then keeps across Draw
as; its reset goes back to the default.

Every section is the same control. Where strokes can differ from mark to
mark — the marks' own outline, lines grouped by the Connection variable
(a line chart's, a radar's, and an area chart's edges: each layer reads
the variable off its first row, as its points do), line segments and the
Interval line (each interval mark is one row) — it leads with **Vary
by**: "— none —" is one thickness; a categorical or ordinal variable
swaps it for one thickness per level, seeded at the single value. (The
other overlays' strokes take one thickness.) The Interval line's levels are seeded
at the thickness its section shows — its own, else its Draw as's
default — and each interval mark takes its row's level's thickness
through one resolver (`intervalLineWidthResolver`,
lib/intervalLineStyle), a blank value or a level with no thickness of
its own taking the single one; the thick error bar's 2.5 × and the
median's 1.5 × multiply the row's thickness as they multiply the single
one. "Interval ends" styles a Segment's end points, not its line, so it
is not listed; "Intervals" is (§3.3): one thickness per interval that
draws a line, each level showing its untouched thickness — the thick
error bar's 2.5 × — until it is given one, which then replaces the
factor (only edits are stored, so the defaults keep following Draw as). A mark's outline takes its level's thickness
through the one outline resolver (`markOutlineResolver` /
`outlineWidthResolver`, lib/markOutline) — points, bar segments, slices,
cells, treemap / sunburst / packed-circle nodes, flow nodes and ribbons,
map regions and map points alike; a mark built from many rows reads its
first row, and a level with no thickness of its own (or a mark with no
value) takes the single one. 0 is a thickness: that level draws no
outline. On a flow diagram only the endpoint columns are offered, as for
every other "Vary by" there.

Nothing moved in storage: each thickness is still saved with the part it
belongs to, so saved charts, themes and the API's setting paths are
unchanged; the outline's "Vary by" adds two optional keys, and the
Interval line's two more (`shape.intervalLineWidthField` /
`intervalLineWidthByValue`), absent on every chart saved before them.
Every thickness "Vary by" draws a legend once its levels differ (§8,
"Thickness legends") — the marks' outline, the line, segments and the
Interval line alike; a "Vary by" just picked, its levels seeded at the
single value, draws none. The panels the
thicknesses used to sit in — Connection → Line properties, Shape, Length
→ Segment properties, Color → Regression line — each carry a link to the
Size section instead, and the "edited" dot for a thickness lights the
Size row. A row shadowed by a conflicting channel stays live while its
options still style something: Size wherever a point or any stroke is
drawn, Shape wherever glyphs are.

Two words are fixed across the menus. A stroke's size is its
**thickness** ("Thickness" under each Size section; "Outline thickness"
and "Tassel thickness" where a legend or tooltip names its own); "Border" is kept for boxes (the legend, caption,
annotations, the panel border). And the option that makes a part follow
another instead of taking a color of its own is **Auto**, with a line
under it saying what it follows (a point its line, a radar's line its
polygon's fill, a regression line its group).

**A bounded value is a slider; a pixel value is a number box.** Every
mark option with a fixed range — an opacity, a saturation or brightness
level (single, per category, or the Min / Max of a mapped variable), a
smoothing amount, jitter, a width multiplier — is the one `Slider`
component (`src/components/ui/Slider.tsx`): the slider to drag to a look,
and beside it the number in a box that can be typed into and stepped
with its arrows. Fractions that read naturally as percentages (smoothing
amount, jitter) show as 0–100 %; multipliers carry a "×". Sizes and
thicknesses have no upper bound worth drawing a track for, so they stay
number boxes, all the same width, with "px" after them. (Opacity used to
be a number box while saturation was a slider with a read-only number,
and there were five hand-built sliders.)

X-position, Y-position, and Facet panels are always available; users
can configure axis settings even before a field is mapped.

**Blank-means-auto number inputs** (panel width / height, facet rows /
columns, legend width, inside-legend X, gradient bar length, caption
width / height, title and label font sizes): a blank field
shows the resolved auto value greyed as its placeholder. The first
spinner click or arrow key steps from that displayed number — never
from the field's minimum or 0 — and focusing the field commits
nothing. Clearing the field returns it to auto.

### 4.1 Color panel (the hue channel)
The hue channel's panel is labeled **"Color"** in the UI. The fill
palette section branches on field type:

- **Categorical** — palette dropdown sourced live from the active
  theme's Categorical Palettes. Per-value color override grid (click
  swatch → pick color). Each row also carries a palette-icon button
  that opens a popover of the current palette's swatches (wrapping at
  6 per row, current color highlighted) — pick one to commit it and
  close. A down-chevron at the popover's bottom expands it with the
  theme's other palettes (categorical then ordinal, skipping any whose
  colors duplicate one already shown), each palette as its own
  whitespace-separated swatch group, so a color can be borrowed from a
  palette the chart isn't on; the chevron flips to collapse them and
  the popover reopens collapsed. Stack mode (stack / group / overlay) for bars
  and areas. **Area charts** also get a separate "Line color" section
  with its own palette dropdown (lets the user pair a light fill
  palette with dark strokes); per-value line color overrides supported
  there too.
- **Ordinal** — palette dropdown sourced live from the active theme's
  **Ordinal Palettes** (a separate palette set from Categorical).
  Same per-value override grid and stack-mode toggle. Same separate
  "Line color" section for area charts.
- **Interval ends** (§3.3, a Segment's ends) — the Categorical editor
  over the variables at the ends (the categorical palettes, a color per
  variable keyed by its name, no stack mode), with a line saying each
  end takes its variable's color and the segment's line is the Interval
  line. The **Point outline**'s "Vary by" offers it too: the outline's
  own palette and a color per variable (`outlineHue.colors`). While no
  Segment draws, each shows the single color the marks draw in, under a
  line saying Interval ends changes nothing until the intervals draw as
  Segment; every other control holding it says the same.
- **Intervals** (§3.3) — on the Interval fill and Interval line items
  only: the Categorical editor over the intervals that draw the part,
  each row named "from – to" and its color keyed by the interval's slot
  (the fill palette for the fill, the categorical palette for the line,
  no stack mode). While fewer than two intervals draw the part, the item
  shows its single color under a line saying why.
- **Other color encodings inherit Color's palette positions.** Any
  other categorical color encoding that varies by the SAME variable as
  Color — data labels (layer color and per-variable label colors), the
  color slots (connection line, rug, Interval fill / line, violin/box,
  density curve, stem, regression, map points), Outline, and the
  area/radar line palette —
  defaults each value to the entry at the same POSITION in its own
  palette as the value's Color pick holds in the Color palette. Color
  using the 2nd and 4th categorical colors gives the labels the 2nd and
  4th text colors; when the second encoding uses the same palette, it
  simply matches Color. A value with no Color pick, or a custom color
  that isn't in the Color palette, keeps its default position. The
  secondary encoding's swatch grid shows these inherited colors as its
  defaults (reset returns to them), and its own per-value edits still
  win. Nothing is stored: the inheritance is derived at render time
  (`linkColorConfigs`, `lib/linkedHueColors.ts`), so later Color edits
  flow through.
- **Quantitative** — gradient picker (viridis, plasma, etc.) plus
  custom 2-stop or 3-stop gradients with explicit low/mid/high colors
  and optional pinned domain values. Each stop's value box shows the
  computed auto value as its greyed placeholder (data min / mid / data
  max) rather than the word "auto"; typing a value pins that stop.
  Every stop row (preset steps, Low/Mid/High, and manual steps) also
  carries the palette-icon palette-popover button beside its swatch,
  offering the theme's default categorical palette (expandable to the
  theme's other palettes) so a gradient stop can borrow a theme color;
  picking one commits through the row's normal edit path (so editing a
  preset still transitions to a custom gradient).
  Diverging gradients (presets and saved) center their mid stop at 0
  whenever the data spans 0 — the palette's neutral marks the sign
  change — falling back to the domain midpoint for one-signed data.
  The stop rows read High → Mid → Low top-to-bottom (matching a
  vertical gradient legend, high values on top); the free-form
  manual-stops editor keeps its ascending Step 1..N order.
  Each High/Mid/Low row carries its own inline "reset" link, shown
  only when that row's color or pinned value differs from the
  palette's default; only the free-form manual-stops editor keeps a
  whole-palette reset button (its rows have no stable per-row
  default).
  Custom gradients (saved linear/diverging and manual stops) also get
  an **Interpolation** dropdown — the color space the scale blends
  through between stops: **RGB** (default; matches CSS gradients and
  all charts saved before the option existed), **HSB** (rotates
  through hue), or **OKLCH** (perceptually uniform; avoids RGB's
  muddy midpoints between distant hues). Hue-carrying spaces take the
  shorter arc around the wheel, and an achromatic stop (grey/white/
  black) borrows the other stop's hue so grey→blue ramps stay blue.
  The row is hidden for presets — those are continuous baked ramps
  with every in-between color already specified, so there is nothing
  for the option to control (editing a preset transitions to a custom
  gradient, at which point the row appears). The legend's gradient
  bar samples the live scale densely for its CSS gradient, so the bar
  tracks the chosen blend space instead of CSS's sRGB approximation.
  The gradient config **survives encoding round-trips**: switching the
  Color variable to a categorical field stashes the quantitative
  config (and vice versa — categorical per-value overrides stash when
  a gradient takes over), and mapping a matching-kind field again
  restores the stash instead of re-seeding the theme default.

**Color slots** — every colorable mark part gets its own subheader in
the Color panel, driven by a registry (`lib/colorSlots.ts` — the Color
menu's view of the one table of per-part targets, `lib/partTargets.ts`;
see "One table of targets" below). Fill and
Outline come first (they keep their own storage as the `hue` /
`outlineHue` channels and are rendered via adapters); the remaining
slots — Line, Rug, Interval fill / Interval line (§4.4b), Violin
fill/outline, Density-curve fill/stroke, Regression line / Confidence
interval, Stem, radar Spine, geo-point fill/outline, the combo's Point
fill (§3.3; *Auto* = the line color,
so points sit on their line in its color instead of the bars' Color
mapping) — each store an optional
field mapping (palette + per-level overrides) or, when no field is
mapped, a single color seeded from the theme. Slots only appear when
their chart mode and feature gate apply (e.g. Rug requires the
histogram or density display to be on). Resolution is
**slot-config-if-present, else the legacy per-feature config field**
(e.g. `connection.strokeColor`, `histogram.rugColor`), so saved
visuals keep their colors unchanged until the user touches the slot.

**Lines follow Color** — on a line chart (X and Y mapped, a series
variable on Connection that is neither of them, nothing on Length:
not a dumbbell, bars, an area chart, or a "line" whose Connection is
its X), mapping a variable on Color also sets **Line → Vary by** to that
variable, stored exactly as the person picking it would store it, on
Color's own palette (the categorical palette for a categorical
variable, the ordinal ramp for an ordinal one, Color's gradient for a
quantitative one), so each line draws in its points' color. Mapping
Connection while Color is mapped does the same. It happens at the
pick only (`lib/lineFollowsColor.ts`, called by the encoding shelf
and by chart specs; a spec's result carries a note saying so): saved
charts don't change on load, unmapping Color leaves the slot as it is,
and it never overrides a line color someone chose: a Line slot on
another variable, a Line single color off the theme default, or an
older connection line color (global, per value, or a line palette).
Moving Color from one variable to another moves lines that still
follow the old one (varying by it with only the seeded state) to the
new variable, re-seeded on Color's palette; a Line slot someone edited
(another variable, a picked palette, a rule, per-value colors) stays. A
Line slot that only follows Color this way is the untouched state, so
it lights no "changed" dot; a per-value line color, a rule, or another
palette does.

**Color-following slots** — Interval fill, Interval line, Violin / box
fill, Violin / box outline and Density curve fill have no "Auto"
option. Untouched, each one varies by the Color variable: its "Vary by"
shows that variable and its Palette shows what it draws. The fills use
the theme's **Default fill palette** (Settings → Theme → Palettes;
typically lighter tints of the default categorical palette, so a body
reads as a pale version of its marks), else the default categorical
palette. The outlines and the Interval line use Color's own palette, so
they draw in the marks' colors. A per-value Color pick carries over by
palette position, as for every secondary encoding. The default applies
only when Color maps a variable the part can key by:
- violin / box: the overlay's category variable (a body is one
  category; any other variable could vary inside it). Otherwise it
  draws its single color. An interval drawn as a Box is not a violin /
  box: the Violin / box parts style only the computed overlay.
- density-curve fill: any discrete Color variable, while "Fill under
  curve" is on. Varying by it splits the curve into one filled KDE per
  value, with its own Density curve legend.
- Interval fill and Interval line (§4.4b): ANY Color variable — each
  interval mark is ONE row, so nothing can vary inside it (the
  candlestick's up / down colors). The Interval line takes Color's own
  palette (a categorical or ordinal variable) or gradient (a number or a
  date). The Interval fill is ALWAYS a pale version of the line's color,
  never the color itself — a bar or box body in its outline's own color
  hid the box's outline and median line and the points on a bar: a
  categorical variable on the theme's fill palette where the theme sets
  one apart; otherwise (no fill palette — both shipped themes — or an
  ordinal variable, or a gradient) on the line's palette or gradient
  with every color computed pale (`paleTint`, lib/colorSlotDefaults: the
  color's lightness lifted on the Brightness dial to 0.85, its hue kept —
  what the color draws as at 0.3 opacity on white, `#EF476F` →
  `#FAC8D4`, and the shipped themes' own pale tints; a preset gradient is
  sampled into stops first, a diverging one keeping its middle on 0). A
  per-value Color pick from Color's palette reaches the line as that
  color and the fill as its pale version (by palette position). A BAND is
  the one exception: it is translucent (0.3), which already draws it
  pale, so with no fill palette it keeps its line's colors, as it always
  drew. The same default whatever else the intervals draw as (error bars,
  box, bars, segment, ticks), so switching Draw as keeps their colors.
  Read-time only — nothing is stored, and an Interval fill color of the
  user's own always wins; the Color panel's Interval fill item reads the
  same default (`defaultColorSlot`), so its swatches show the pale
  colors the chart draws. Untouched they add no legend section — the
  Color legend already decodes them; once given a "Vary by" of their
  own (another variable, Intervals, other colors) they draw one (§8).
  On a band the fill lists only what is constant along its series
  (§3.3).

**Every part's "Vary by" decodes in the legend.** The same holds for
every other color target — the Line, Polygon fill, the point fills,
Stem, Regression line, Confidence interval, Violin / box fill and
outline — and for each part's Opacity, Saturation and Brightness "Vary
by", the marks' own Outline included (§8, "Part legends"). Untouched,
or following Color (a line chart's Line, stored on Color's variable and
palette when Color is mapped), a part adds nothing; given a variable or
colors of its own, it draws a section, or is drawn through the swatches
of the section on its variable.

With NO Color variable, the marks draw their single default color. When
that color is an entry of the categorical palette (the visual's, else
the theme default) and the theme sets a fill palette, the violin / box
fill, density-curve fill and Interval fill take the fill palette's entry
at the SAME position, the analogous pale tint. Otherwise the first two
keep the theme's distribution fill color, and the Interval fill takes a
pale tint COMPUTED from the marks' color (`paleTint`, above; a band keeps
the marks' color, its 0.3 making it pale). The Interval line takes the
marks' color itself; the violin / box outline never changes here.
A theme can give the two Interval parts single colors of their own
(Settings → Themes → Distribution, regression and intervals →
**Intervals**, §12), as the violin / box overlay has its Stroke and
Fill: a set **Interval line** or **Interval fill** color replaces that
part's derived color here — on a band too, and over a fill-palette
twin — and is the color its Color-following "Vary by" falls back to.
Each part reads only its own: a theme that sets only the line keeps
the fill's pale marks' color. Read live through the same default
(`intervalSingleColors`, lib/colorSlotDefaults), so the chart, the
Color menu's swatches and the legend follow a theme edit, and nothing is
stored; a color picked in the Color menu still wins, and picking the
theme's own color back reads as untouched.

**One rule for Auto: a body under a line or under points takes the
theme's fill palette; a line, an outline or a point takes Color's.** The
same derivation gives two more bodies their Auto, and these two keep an
"Auto" entry in the list (shown while untouched, with a line saying what
it follows) because they used to match their marks exactly:

- **Polygon fill** (a filled radar): each polygon takes the fill-palette
  color of its series — by the Color variable, read off the polygon's
  first row, or with no Color variable the pale twin of the marks' single
  color. The polygon's outline (the **Line**) on Auto stays in Color's
  palette: the series' point color. Once the polygon is given a color of
  its own the outline follows that, as before.
- **Confidence interval** (a regression band): when the fits are split by
  the Color variable, each band takes its group's fill-palette color. A
  pooled band keeps the theme's band color.
- **Area fill with nothing on Color** (one area, or several split by
  another variable): left on the theme's color, the body takes the
  fill-palette twin of that color, and the Line and the points on it keep
  the color itself — the look areas colored by a variable already have
  (`areaBodyAutoFill` / `withAreaBodyDefault`, applied to the render
  configs only). The Color menu shows what is drawn: the pale color as
  the **Area fill**, the series color as the **Line**. A fill the user
  picks is theirs: it is stored, drawn as picked, and the Line follows it
  as before; its reset goes back to the theme's color, and so to the
  pale body. It applies where the theme's color has a twin in the
  theme's fill palette; an unfilled area (drawn as lines) has no body
  and keeps the series color.

The first two apply only where the fill palette really is the marks' pale twin:
the theme has a fill palette AND Color still draws in the theme's default
categorical palette with no category recolored
(`colorAtThemePalette`). With a palette picked for Color, a recolored
category, an ordinal or continuous Color variable, or a theme with no
fill palette, they match their marks as before. The built-in System
themes set no fill palette, so charts in them are unchanged.

The default is derived at render time (`lib/colorSlotDefaults.ts`,
`withColorSlotDefaults`), never stored, so it keeps tracking the Color
variable and the theme. Any explicit pick stores the slot and wins:
"— none —", another variable, a palette, a swatch or a single color.
Re-picking the Color variable clears the stored slot and returns to the
live default, as does any edit that lands back on the default (a Reset,
a swatch put back). The single-color Reset returns to the analogous
tint when that's the default.

**Color rules** — Fill, Outline, and Line each end in a right-aligned
**"+ Add color rule"** link (no standing subsection: the swatches
above are the primary control, the rules the exception path). Each
rule is a condition box plus a color; the first matching rule's color
replaces whatever the palette, gradient, or single color would have
drawn for that mark. The grammar is the data-label text-color
grammar: `>`, `<`, `>=`, `<=` compare numbers; `==` and `!=` also
match text; a rule may open with a variable in braces (`{Profit} <
0`, see §6.5's `{Variable}` conditions) to test that variable in the
mark's rows instead. An implicit rule compares against the
subsection's own mapped variable — Fill's Color variable (a derived
source's value for Count / Density / Nesting depth), Outline's
variable, the Line slot's "Vary by" variable — so it never fires while
that variable is "— none —"; the `{Variable}` form fires either way,
which is how a single-color bar chart turns its losses red. The help
line under the rules says which it is. Storage: Fill rules live at
`channelConfigs.fillColorRules`, Outline rules on the Shape config
(`shape.outlineColorRules`), Line rules on the Line slot
(`colorSlots.line.colorRules`; the first touch writes a well-formed
slot, which then owns the stroke). Precedence: a fill rule applies
BEFORE saturation / brightness modulation (a rule-colored mark still
shades like its siblings) and under the Shape panel's per-category
fill overrides; an outline rule sits under the per-category stroke
overrides and over the Outline scale color; a line rule beats the
slot's scale color and single color. Every mark-drawing renderer
honors fill rules — bars, areas, pies, scatter / radar points,
heatmap cells, hierarchy nodes with a row, and the geo family — the
same set that honors outline rules; hexbins and flow diagrams have no
rule-aware fill, so Fill hides the link there. Categorical legend
swatches recolor by the implicit rules (a swatch has no rows for a
`{Variable}` rule); a slot legend applies that slot's own rules. Any
rule lights the subsection's and the menu's changed dot; an emptied
list does not. Renaming a variable rewrites its `{token}` in every
rule. The X / Y axis panels carry the same link under their Tick
labels Color row, for the labels themselves (§5.1 "Color rules").
Every single-color swatch shown when "Vary by" is set to "— none —"
(the Fill panel's default fill, each color slot, and the Shape panel's
outline color) carries the same palette-icon palette-popover button
as the per-value override rows, offering the active categorical
palette's colors (the chart's picked palette when one is stored, else
the theme default) as one-click alternatives to the open-ended picker.
That open-ended picker is the app's own popover, not the browser's
`<input type="color">` (which looked nothing alike across browsers:
Chrome's swatch square, Safari's OS color panel with its crayon grid).
Clicking a swatch opens a saturation × brightness square under the
chosen hue, a hue strip, and a hex field; edits apply live as you drag
or type, the hue is kept while you pass through white, black or grey,
and the popover follows the sidebar's scroll. Escape, Tab past either
end, or a press elsewhere closes it; arrow keys (Shift for steps of 10)
drive both sliders from the keyboard.
Swatches that color TEXT rather than marks — the shared font editor's
Color row (chart title, subtitle, axis titles, per-axis tick labels,
facet titles, chord ring tick labels), the caption's Text color, an
annotation's text color, and every data-label color (fallback color,
text-color rules, per-variable slots) — carry the same button but lead
the popover with the theme's designated TEXT palette (Settings →
Theme → Palettes → "Text palette"), which is typically darker shades
that stay legible at text sizes. Themes with no text palette fall back
to the default categorical palette, and the popover's chevron still
reaches every other theme palette either way.

The text palette is also the DEFAULT scheme when label color varies by
a CATEGORICAL variable, not just the popover's lead: mapping a
categorical field to the Data Labels Color channel — or picking one in
a per-variable color slot's "Vary by" — seeds that slot's palette from
it, since the mark palette's lighter slots rarely survive at text size.
It is a seeded default, so the Palette dropdown below re-picks freely
("Match chart colors" included), a palette already chosen is never
overwritten by a later re-mapping, and ordinal fields keep their
ordered ramp (the order carries meaning the text palette doesn't
encode). Labels colored by Color's own variable take Color's palette
POSITIONS in their palette, so they add nothing to the legend; colored
by another variable (or with picks of their own), they draw a section
whose swatches are "Aa" in each level's color (§8, "Part legends").

The theme's **Default fill palette** (Settings → Theme → Palettes,
`Theme.defaultFillPaletteId`, unset = the default categorical palette)
plays the same role for FILLED bodies that pair with the marks. It
seeds the violin / box fill and density-curve fill when they vary by a
categorical variable (their untouched Color-following default
included, see Color slots), and their single-color swatch's popover
leads with it.

Aggregate shapes (violin / box) resolve a mapped slot field against a
representative row — the first data row of the shape's category (or of
the panel, for the single-variable violin) — so "Vary by" works for
any field that's constant within the category, such as a facet field,
not just the category-axis field. A field that varies within the
category resolves from that first row.
The Opacity panel has the same structure (`lib/opacitySlots.ts`): a
universal Outline (border) slot plus the per-part slots; Fill opacity
reuses the overall `opacity` encoding. One part's untouched level
depends on what the chart draws: the **Interval fill** starts at 0.3
on a band — translucent, so nested bands read darker where they
overlap — and at 1 on a bar or a box body (`intervalFillDefaultOpacity`,
the table's `defaultLevelIn`). The menu shows that level as the
slider's value, its reset returns to it, and an edit that lands back on
it stores nothing (`normalizedOpacitySlot`; a settings patch stores the
same way), so the part keeps following its Draw as. (A band used to
draw at a hidden 0.3 × the points' Fill opacity.) The Interval line
starts at 1. The Saturation and Brightness
panels have it too (`lib/modulationSlots.ts`): **Outline**, **Line**
(with a connection), the overlays and second parts each chart draws; the
Fill subheader reuses the overall encoding.

**One table of targets (2026-11-15).** Those three registries are views
of one table, `PART_TARGETS` (`lib/partTargets.ts`). Each per-part
target is written there once: its name, the part it styles, when the
chart draws that part, and what each menu that keeps it needs (Color:
the theme color it starts from and whether it has an *Auto*; Opacity:
the level it starts at). So a part cannot be named differently, or
offered on different charts, from one menu to the next — they used to
be three hand-kept lists that mirrored each other by convention. "Does
this chart draw it?" is asked of what the mode declares (its `canvas`
traits: a line that joins marks, layers, points over bars, a
distribution display, bubbles or dots over regions, a flow) and of the
setting that switches the part on — never of a list of chart types.
`lib/partTargets.test.ts` writes the answer out by chart type, so a
change to a trait, or a new chart type, shows up there. The one place
the menus differ is storage, and the table says so: an area chart's own
outline is its Line, which Opacity keeps under `border` and Saturation /
Brightness under `line`. A part's modulation is absolute (its slot alone,
independent of the Fill); the overlay body's fill modulates BEFORE a
body pattern tiles over it, and the pattern ink still pairs on the
pre-modulation fill, exactly as a mark does. A filled radar (Connection
▸ "Fill polygon") adds a **Polygon fill** opacity slot: a level-only
multiplier on each series' Fill opacity (default 1 = unchanged), so the
polygon body can go translucent while the points stay solid. The
"Filled radar" quick start sets it to 0.25; any other connection quick
start clears it.

While a violin / box overlay is on, the Color, Opacity, Saturation and
Brightness panels title their marks' Fill and Outline subheaders
**Point fill** and **Point outline** (as the Pattern menu always names
its point target beside its body subsection), so the point and body
targets read as peers. A line chart (scatter with a Connection field)
does the same: its Fill and Outline style the points on the line, so
they read **Point fill** and **Point outline** beside **Line**. The
bar + line combo keeps the plain names — there the Fill is the bars'
(`lib/markPartTitles.ts`).

Which subsections each of those four menus shows for a chart, their
titles and their order are decided in one place, `lib/markParts.ts`
(`colorSections` / `opacitySections` / `modulationSections`); the
panels render what it returns. The Pattern menu's are decided the same
way, by `patternMenu` (`lib/patternMenu.ts`), in the same order as the
other menus — the regression line's dash sits before the violin / box,
with its own reset after its swatches — and by the same "is it
drawn?" answers: **Violin / box fill** is listed exactly when the chart
draws the computed violin or box overlay, and **Interval fill** exactly
when the intervals draw a body (a band, bars, a box; §4.4b), each with
or without a Pattern variable. The
function says how the menu reads Pattern
for the chart (a fill, a dash, or both) and its sections in order. The
matrix test checks, for one chart of every type, that the headers the
Pattern panel shows are exactly the list that function returns.

The renderers share the rules for the two parts most charts draw.
`lib/lineStyle.ts` resolves the Line — cap, smoothing, the dash and its
precedence (a Pattern category's custom dash, the line's own stored
dash, the category's swatch, the default), "Blank", and the gap color —
for a line chart's lines, an area's edges and a radar's outlines.
`lib/pointStyle.ts` resolves a point's glyph and its fill and outline
color (a Shape category's own, a matching outline rule, the Outline
variable, the single outline color; shaded by the Point outline's
Saturation / Brightness) for scatter and line charts, combos, radar,
and the glyph of an area chart's points. Each renderer used to carry
its own copy of those lines. Two tests keep the answer honest:
`markParts.matrix.smoke.test.tsx` snapshots what every mark-styling
panel offers for one chart of every type, and `lib/markParts.test.ts`
records, per chart, the parts one menu lists and another does not — a
list that is meant to shrink to nothing.

An area chart names four parts in the Color, Opacity, Saturation and
Brightness menus, in this order: **Line** (the layer edge: the linked
outline editor in Color, the Border slot in Opacity, the Line slot in
Saturation / Brightness), **Area fill** (the body — plain **Fill**
while the area is unfilled), **Point fill** and **Point outline**.
The Line's rows (a palette, a color per level, or one color) show what
the edges DRAW. A Line item kept from a line chart (`colorSlots.line`,
which a line chart stores when Color is mapped and which survives a
switch to an area chart) still owns the edges, so its colors show in the
rows, each with a reset. The first edit to a row (a color or a reset)
adopts it (`adoptKeptAreaLine`): its colors become the rows' own picks,
the item goes, and the edit applies — nothing else changes, and a reset
then goes back to the line palette's color. Picking a palette or one
color drops the item (`dropKeptAreaLine`). The settings API does the
same (`settingEffects`: `connection.lineColors` adopts; `linePalette`,
`linePaletteId`, `strokeColor` drop), unless the patch sets the item
itself. The point parts show only while the chart draws points
(`areaPointsOn`: a Connection field mapped and Show points not `none`).
Point fill is a slot (`areaPointFill`, in `colorSlots` / `opacitySlots`
/ `saturationSlots` / `brightnessSlots`); untouched, a point takes its
line's color as drawn (**Auto**) at full opacity. Point outline
is the marks' outline, the same as on a scatter or line chart: the
Color menu shows the shared outline control (`shape.outlineColor`,
theme-seeded; "Vary by" = the `outlineHue` encoding; color rules), the
ring's width is Size → Point outline (0 = no ring), and only its
opacity / saturation / brightness are slots (`areaPointOutline`), since
the Border slot is the area's Line. A variable mapped to a point slot
resolves off the layer's representative row (one layer = one series).
So does the Point outline's "Vary by": the layers are NOT split by the
outline variable, so each layer's ring reads it off the layer — Color's
value when both are on one variable, else the layer's first row — and
never touches what the Line and the Point fill read.
The points no longer follow the Line's opacity. Their size is the
marks' default size (Size menu → Point → **Size**, `defaultRadius`,
theme-seeded), as for a scatter or line-chart point. A variable mapped
to Size sizes them through the Size panel's scale (Scale by, Min /
Max): each point reads the rows aggregated into it (one layer at one
category) — their total for a numeric variable, as the measure is
totalled, else the first row's level — and a point with no rows keeps
the default size. Size and Shape style only the POINTS, so in the
legend neither joins the layers' section (whose swatches are areas);
on one variable they group with each other instead. Where the points
have a section of their own on that variable (their fill or outline
varies by it), that section draws each point at its level's size and in
its level's glyph (`PartSection.pointSizes` / `pointShapes`) and Size /
Shape draw none; otherwise — or Size on a number — they keep their own
legend (one, together, on a shared variable).

**The points are glyphs, like a line chart's.** They take the Shape row's
**Default shape** (custom glyphs included), a **Shape variable** — read
off the rows aggregated into the point, like its size — and the Angle
row's default angle, which turns them. (They used to be circles whatever
was picked, with the Shape row greyed out, though the same points on a
line chart took all three.) An untouched point is still the one
`<circle>` it was; any other glyph draws through `GlyphMark` with the
same fill, outline, opacity and size. The area modes declare
`canvas.shapeRole: "glyph"`, so the legend shows a Shape section for a
mapped Shape variable and the Default shape reaches the legend's swatches.

Size, Shape and Length therefore do NOT conflict on an area chart
(`channelsConflictIn`, used by the shelf and the chart spec alike): the
Size and Shape rows and their panels stay live beside Length, and mapping
one leaves the others mapped. The rule is about what Length MEANS: it
shadows Size and Shape only where it turns the marks into segments (a
scatter). Where it is a measure and points are still drawn the conflict
lifts — on an area chart and on a bar + marks combo — and a shadowed row
whose OPTIONS still style something stays live even where mapping a
variable would conflict: the Size row wherever a point or any stroke is
drawn, the Shape row wherever glyphs are.

**Area palette defaults.** When the theme designates a fill palette
(Settings → Themes → Palettes; distinct from its default categorical
palette) and the Color variable is categorical, a chart that BECOMES a
filled area — "Fill area under line", an area quick start, or the
settings patch — takes the fill palette for the Area fill and the
regular categorical palette for the Line (which Point fill matches).
Only untouched picks move (`withAreaPaletteDefaults` in
`lib/connectionEdits.ts`); unfilling, or a non-area quick start,
returns picks still at those defaults to the regular ones
(`withoutAreaPaletteDefaults`), and a theme switch follows the new
theme's pair (`followAreaPaletteDefaults`). They count as the area's
untouched state for the Color dot. Charts already saved as filled
areas are not changed. A Color variable picked on the shelf AFTER the
chart became a filled area gets the same pair at that moment
(`withAreaFillFollowingColor`) — it used to keep the regular palette for
its bodies, because the palettes were set when the area was filled and
only then. A single-series area (no Color variable) fills in its one
color, as before.

### 4.2 Pattern panel
Behavior depends on chart context:

- **No connection mapped** (bar / area / scatter): SVG fill patterns
  (six pattern shapes). Per-value pattern picker. The pattern tile
  sits on the mark's OWN fill — a patterned bar keeps its color —
  whether hue drives that fill or not, and the ink pairs with the
  fill's palette swatch (the theme's per-hue ink overrides, then the
  cross-palette table), else the theme's Ink color. **Ink color** is
  an inherit-mode swatch: empty = that pairing, previewed in the
  swatch; a pick is an explicit override. There is no Background
  swatch: the tile IS the mark's fill, which the Color menu already
  owns. A `backgroundColor` an older save still carries (or the
  theme field that used to seed it) is inert everywhere — renderers,
  legends, chips — so such visuals follow their Color-menu fill like
  any other.
  A **Scale** box under each Color picker zooms that category's tile
  (×0–×4 by 0.1; blank = ×1). Dots and stripes swell by the full
  factor while their spacing grows a little less (tile side ∝
  scale^0.85 — `PatternDef.spacingExponent`), so zoomed-in dots don't
  drift apart as fast as they grow; the crosshatch and checker magnify
  uniformly. Stored sparsely in `pattern.scales[category]` (`pattern.defaultScale`
  for the no-variable default pattern; `polygonScales` /
  `defaultPolygonScale` for the radar polygon fill) and baked into the
  `<pattern>` def's id, so the legend and the Pattern menu's chips
  render the same zoom as the marks. A stored 0 draws at ×0.1 — a
  zero-size SVG tile paints nothing, which would make the marks vanish.
  On its own row below, a **Rotate** box turns that category's tile
  grid (−180° to 180° by 1°, clockwise; blank = 0°): 45° lays the
  diagonal stripes horizontal, −45° stands them vertical — which is why
  the palette no longer carries straight vertical / horizontal stripe
  entries. Their two slots hold a **wave** and a **zig-zag** instead:
  filled bands of constant height along the stripe, zooming uniformly
  with Scale — the wave half ink and half background, the zig-zag 0.3
  ink (a little heavier than the diagonal stripe, lighter than the
  wave). Scale and Rotate each carry their own reset link once set, and
  emptying either box resets it too. Saved picks of the old straight stripes (visuals v14,
  channel configs v8, map no-data v9, and bundles / seeds exported
  before 2026-11-09) migrate to the diagonal stripe turned ∓45°, so
  those charts draw as before. The grid as a whole turns (`patternTransform` on the
  `<pattern>`), so the tile size and spacing are unchanged. Stored
  sparsely like Scale (`pattern.rotations[category]`,
  `pattern.defaultRotation`, the `polygonRotations` / `violinRotations`
  twins), normalized into [0°, 360°) and baked into the def's id, so
  legend swatches and the menu's chips turn with the marks. Each
  category's Reset link clears its rotation along with its pattern, ink
  and scale picks.
  With no pattern variable mapped, the panel's **Default pattern**
  picker (`defaultPattern` + its ink) fills EVERY mark — scatter
  points, bars, area layers, and pie wedges alike (the pattern tile's
  background is each mark's drawn fill, or the Background override
  when hue is unmapped; `defaultPatternInk` null = the fill's paired
  ink, else the theme ink — `resolveDefaultPatternInk`). Geo and
  structure modes keep their own pattern semantics and ignore it.
- **Scatter line segments, no connection** (Length / Angle marks — see
  "Pattern on segments" under the Length panel): the panel leads with a
  **Segments** toggle, *Dash* / *Fill*, showing the resolved state (auto
  = Fill once the base segment thickness holds one pattern tile; a
  `.vc-help` line names the threshold while auto; a reset link returns
  to auto by STRIPPING the key). In Fill the panel is the fill form
  above (the tile paints the segment's stroke). In Dash it is the
  dash-only form: the **Line dash** default picker, **Fill dash gaps**
  with its gap-color swatches, and one dash picker per category with a
  variable mapped — the same connection-config fields the line chart
  writes, minus "Apply pattern to range" (a segment has no from / to).
  The Pattern legend's swatches draw as segments too: tile-stroked or
  dashed, at the chart's thickness and cap (the combined legend likewise
  when pattern shares hue's variable).
- **Connection mapped, no shape encoded** (line chart): swatches are
  line dashes (`dashed`, `dotted`, `dash-dot` — `solid` is implicit
  via the "None" button). Patterns drive line stroke style; points
  default to "None" until the user specifically picks a fill. With no
  pattern variable mapped, the default Line-dash row writes
  `connection.defaultDashPattern` (the field the line renderers read;
  its "+" (custom dash) chip writes `connection.customDashPattern`, which
  wins when it parses) — storage deliberately SEPARATE from the
  Point-fill row's `defaultPattern`, so picking a dash never silently
  picks a point fill. With a variable mapped, per-category picks resolve through
  `pattern.dashOverrides` / `pattern.customDashOverrides`, auto-cycling
  DASH_CYCLE by category position when unset. When the pattern field
  varies WITHIN a line (e.g. a known-vs-projected column on a series
  spanning both), the polyline splits into runs of constant pattern
  value, each run rendered with its own category's dash; consecutive
  runs share their boundary point, and the connecting span takes the
  LATER run's styling (last-known → first-projected IS projection).
- **Connection mapped + shape encoded** (line with distinct points):
  BOTH a "Line dash" row and a "Point fill" row appear. Each row
  writes to independent overrides so picking a dash style doesn't
  apply a point fill. Points default to "None" until explicitly chosen.
- **Area charts** name three targets, in the other aesthetic menus'
  order: **Line** (the layer edge's dash — the same default / per-
  category / range / gap-fill dash controls as a line chart, drawn on
  filled areas as on unfilled ones), **Area fill** (the body: the base
  fill picks, `defaultPattern` / `pattern.overrides`; hidden while the
  area is unfilled, shown even with "No points") and **Point fill**
  (the point markers' OWN pattern, tiled over the point fill:
  `pattern.defaultAreaPointPattern` / `defaultAreaPointPatternInk` /
  `areaPointOverrides` / `areaPointInkColors` / scales / rotations;
  shown while points draw, "None" until picked). The three never
  share a pick.
- **Filled radar** (radar mode with the Connection panel's "Fill
  polygon" on): a **Polygon fill** subsection joins Line dash and Point
  fill, with its OWN pattern pick — the series polygon body and its
  points are separate targets, so a hatched polygon can sit under
  plain dots. Same shape as Point fill: no variable → a default
  pattern swatch row + ink (`pattern.defaultPolygonPattern` /
  `defaultPolygonPatternInk`); variable mapped → per-category swatches
  + ink (`pattern.polygonOverrides` / `polygonInkColors`), defaulting
  to "None" until picked. The pattern tile's background is the
  polygon's fill.
  Stays available with "No points" (the polygons remain); hidden while
  the polygon is unfilled (nothing to pattern). Radar points read the
  ordinary Point-fill state, defaulting to none like any line chart.
  The LEGEND mirrors the polygon: on a filled radar, hue / pattern
  swatches tile with the polygon pattern (default or per-category
  pick) over the hue color and drop the line-dash overlay, since
  radar polygons don't dash.
- **Violin / box overlay** (a violin or box plot on a strip plot or a
  lone quantitative variable): a **Violin / box fill** subsection joins
  the panel with its OWN pattern pick for the overlay's body — the
  target the Color panel's "Violin / box fill" slot colors — separate
  from the point fill, exactly as the radar polygon is. While it shows,
  the point rows sit in their own **Point fill** subsection so the two
  targets read as peers; that subsection leads with a **Vary by**
  two-way bound to the shelf's Pattern variable (as Color's and
  Opacity's Fill are), so the two targets' variables read side by side. The body subsection leads with its own **Vary
  by** (`pattern.violinField`, the analogue of a color slot's field):
  **Auto** (absent) follows the Pattern variable as the points do;
  **none** (`null`) makes one default pattern fill every body whatever
  the points vary by; a variable makes that variable's levels drive the
  body's picks, independent of the points. Whichever variable is in
  force: no variable → a default pattern swatch row + ink + scale
  (`pattern.defaultViolinPattern` / `defaultViolinPatternInk` /
  `defaultViolinScale`); a variable → per-level swatches + ink + scale
  (`pattern.violinOverrides` / `violinInkColors` / `violinScales`),
  defaulting to "None" until picked. The tile sits on
  the body's own resolved fill (the Violin / box fill color slot,
  untouched = its Color-following default, else a legacy per-category
  override); the ink pairs on that fill before
  the Violin / box fill sat/bri slots modulate it. With a pattern variable mapped,
  each body's category reads off the same representative row its color
  slots resolve against (the first row of its category). Each level's
  swatches, and its Ink color placeholder, preview that level's own
  body: its fill and the ink the chart pairs on it (one color per level
  when the fill follows Color and the pattern varies by the same
  variable); the default row previews the first body's
  (`bodyPatternPreview`, shared with the Interval fill card). Listed
  exactly while the computed overlay draws (§4, rule 1). The legend does not mirror the overlay's pattern
  (it doesn't mirror the overlay's fill color either). Intervals drawn
  as a Box are not this overlay: they take the Interval fill's (below).
- **Intervals** (§4.4b) drawing a body — a band, bars, a box: an
  **Interval fill** subsection, the same card as Violin / box fill
  (one component, `BodyFillSection`) with picks of its own
  (`pattern.intervalField` for its **Vary by**, `intervalOverrides` /
  `intervalInkColors` / `intervalScales` / `intervalRotations`, and
  the `defaultIntervalPattern` quartet), separate from the points' and
  the violin's. Each body reads its pattern category off its own row
  (a band, its series' first row), and the tile sits on its Interval
  fill, the ink pairing before the Interval fill's Saturation /
  Brightness. As on the Violin / box fill card, each level's swatches
  and Ink color placeholder preview the first body of that level as the
  chart draws it — with Color and Pattern on one variable, each level
  in its own color with its own paired ink; with nothing on Color, the
  one fill every body draws. The points' picks no longer reach the intervals: a
  band, bar or box draws plain until the Interval fill is given a
  pattern. Beside it, the points' own picks sit under their
  **Point fill** title. Its Vary by also lists **Intervals** (§3.3) while
  two or more intervals draw a body: one pattern row per interval
  ("los_q1 – los_q3"), keyed by its slot (`intervalFieldSource`), each
  previewing that interval's own body — so a fan chart's inner band can
  be hatched over the plain outer one.
- **Intervals** (§4.4b) drawing a stroke — every Draw as but a band:
  an **Interval line** subsection, the dash of the strokes the Interval
  line draws (`IntervalLineSection`). It leads with its own **Vary by**
  (`pattern.intervalLineField`), as the Interval fill's does: **Auto**
  (absent) follows the Pattern variable, **none** (`null`) is one dash
  for every mark, a variable gives each of its levels a dash of its own
  (listed: the variables Pattern accepts). No variable in force: one
  dash row — None, the dash swatches and "+" (custom), the shared dash
  picker — stored sparsely (`intervalLineDash` /
  `customIntervalLineDash`); a variable: one such row per level
  (`intervalLineDashOverrides` / `intervalLineCustomDashOverrides`,
  keyed by level), each "None" until picked — unlike a line chart's
  lines there is no auto-cycle, so a Pattern variable mapped for the
  points never starts dashing the intervals. Each mark reads its dash
  off its own row (`intervalLineDashResolver`, lib/intervalLineDash).
  The dash runs along the interval: an error bar, a Segment's line, the
  Ticks' high–low line, a box's outline, whisker stems and median, a
  bar's outline. The dash recipes are drawn for the untouched 3 px, so a
  stroke thicker than that — a level varied up under Size, a thick error
  bar's 2.5 × — stretches its dash by as much (`intervalLineDashAt`):
  with round caps an unstretched dotted line that thick would close up
  into a solid one. The short strokes
  that end it — the error bars' caps, a box's whisker caps, the open /
  close ticks — stay solid, since a dash a few pixels long reads as a
  broken cap rather than a pattern. Once a dash can draw
  (`intervalLineDashInEffect`: varying by nothing, a default or custom
  dash picked; varying by something, some level's pick — the same rule
  as the connecting line's follow-on options), the card adds the
  connecting line's two, with the same controls and wording, stored on
  the Interval line's own config (`channelConfigs.interval`, sparse, via
  `withIntervalLineSettings`), never on Connection's:
  - **Apply pattern to range** with **From** / **To** — the per-mark
    form of the connecting line's window (`interval.dashRange`): only
    the interval marks whose POSITION along the CATEGORY axis — the
    axis the intervals are laid out along, not the value axis — falls
    in [From, To] take the dash; the rest draw solid, so a forecast's
    error bars can dash from its first forecast year on. The same text
    inputs, read through that axis's own scale as the line's are
    (`intervalLineDashWindow`, lib/intervalLineDash): a number, a date,
    or — on a categorical axis — a category's name, in the axis's
    order (From "B", To "D" dashes B, C and D); blank = unbounded; a
    value that doesn't resolve is unbounded; From > To swaps; a mark ON
    a bound is inside. Offered only under the one dash (no variable in
    force), directly beneath it, as on a line: while the dash varies by
    a variable — its own, Auto's Pattern variable, or Intervals — the
    rows are hidden and a stored window is ignored
    (`intervalLineDashVaries`), since the variable says where each dash
    applies. There is no "Blank" dash here: an interval mark that
    vanished inside a window would hide data, not pattern a line.
  - **Fill dash gaps** with its gap colors (`interval.dashGapFill`,
    `dashGapColor`, `dashAlternateColors`), the connecting line's block:
    checked, every interval stroke that takes the dash — an error bar,
    a Segment's line, the Ticks' high–low line, a box's outline, whisker
    stems and median, a bar's outline — draws over a solid underlay in
    its gap color (the same geometry, no dash), so its gaps read as the
    gap color; a mark drawn solid (outside the range window, or a level
    with no dash) gets none. The gap color resolves as a connecting
    line's (`resolveDashGapColor`, through `intervalLineGapResolver`):
    the mark's Color category's own row (one gap-color row per Color
    category, keyed by its value) → the single **Gap color** (with no
    Color variable) → the Pattern category's Ink color while the dash
    follows the Pattern variable → the pattern ink paired with the Color
    variable's color, else with the mark's own Interval line color →
    the default pattern ink. Unlike a connecting line's, it is OFF
    until checked — no auto: the interval dashes always drew with empty
    gaps, so an untouched chart is unchanged. Unchecking stores
    nothing. The intervals' legend draws its line samples over the same
    gap color (§8).
  Both dot the Pattern row (and the card) only while a dash can draw,
  and the range only while the dash varies by nothing — left behind on
  a solid line they are no edits. Its Vary by also lists
  **Intervals** (§3.3) while two or more intervals draw a line: one dash
  row per interval (`intervalLineFieldSource`). A dash or an Interval
  fill pattern that varies by a variable draws in the intervals' legend
  (§8), as the points' patterns draw in theirs.
- **Geo and STRUCTURE modes** (choropleth / bubble map, hierarchy
  trees, chord / sankey): always the FILL form, even though
  `connection` is mapped — there it's a KEY (region join / parent
  group / flow source), not a drawn line, and the marks render fill
  patterns that AUTO-CYCLE by category position. The panel's
  per-category glyphs show that auto-cycled default as selected, so
  the picker matches the drawn tiles (the compound form would show
  dash pickers with fills defaulting to "none").

**Swatch rows.** A labeled swatch row puts its label in the label
column and starts its swatches on the label's own line, in the control
column (`LabeledChipRow`, components/ui/LabeledField): each category's
fill or dash row (the category's name), the no-variable **Default
pattern** row and the segments' **Line dash** row. Swatches that don't
fit wrap, every wrapped line starting under the first swatch, so they
keep the column the Ink color / Scale / Rotate rows below them use. A
long category name wraps in its column. The category's reset follows
its last swatch. Swatch rows inside a titled card with no label of
their own (Point fill, Polygon fill, Violin / box fill defaults) keep
the swatches alone on their line. The Maps section's no-data pattern
row is the same row.

**Custom dash patterns** — alongside the built-in dash swatches, a
trailing **"+" chip** (hover label "Custom dash", the same "+" the
Shape and fill-Pattern rows use to add a custom glyph / pattern) opens
an editable text input where the user types a
custom dash pattern as a comma-separated list (e.g., `2,2` for 2px
dash / 2px gap; `2,4,5,2` for an alternating pattern). The input is
placeholder-prefilled with a faint `2,2` to prompt the format.
Available EVERYWHERE a dash row renders: per-category rows with a
pattern variable mapped (`pattern.customDashOverrides`), the
no-variable default Line-dash row (`connection.customDashPattern` —
so the full-line dash and the range window below both take custom
patterns), and the regression-line row
(`x.regression.customDasharray`). None / a swatch / Custom are one
mutually-exclusive choice; a custom value that doesn't parse falls
back to the swatch pick. Custom dash isn't a built-in palette entry.

**Apply pattern to range** — directly under the NO-VARIABLE Line-dash
row (the dash picker chooses WHICH pattern; these rows choose WHERE
it applies) sits an "Apply pattern to range" checkbox plus **From** /
**To** text inputs. When on, ALL line dashes — built-in swatch or
custom dasharray — draw only within [From, To] along the axis the
line runs along (X; Y for a line over an interval band whose
categories run down Y, §3.3); outside the window the line renders solid in the
same stroke — the known-vs-forecast look (solid actuals, patterned
forecast: pick a dash, set From to the forecast start, leave To
blank). While the range is on with no dash picked (and no parseable
custom value), the range draws nothing on its own. While the range is on, the dash row
also grows a **Blank** option (`defaultDashPattern: "blank"`): inside
the window the line doesn't draw at all — a true gap in the line —
unless "Fill dash gaps" is on, in which case the window is painted by
the gap-color underlay alone (a solid run of the gap color, no
dashes). Blank only exists inside the range window: the swatch is
hidden while the range is off, turning the range off retires a stored
blank pick back to solid, and the renderers treat a lingering blank
with no active window as solid. A parsed custom dasharray still wins
over the swatch pick, blank included. Values are raw axis values like value-mode
annotation coordinates (numbers, dates, or categories); blank =
unbounded; a value that doesn't parse is treated as unbounded;
From > To swaps. One GLOBAL window per chart
(`connection.dashRange`) shared by scatter connection polylines and
area line-mode edges; the boundary points are interpolated so the
solid and dashed segments meet exactly, and the alternate-color
underlay only backs the dashed part. With a pattern VARIABLE mapped
the rows are hidden and any stored window is ignored by the
renderers — the variable itself says where each dash applies, and
the two windows would conflict. The regression line has its own
independent window (`x.regression.dashRange`) with the same rows in
its Pattern-menu subheader. Fits are per panel when faceted (same
values, each panel's own scale).

**Fill dash gaps** — every Line-dash section carries a "Fill dash
gaps" checkbox (`connection.dashGapFill`). Checked, the gaps between
dashes are painted by a solid underlay so a dashed line reads as one
CONNECTED two-color line — and the section reveals editable
**gap-color swatch rows, one per COLOR-encoding category** (gap
colors pair with line colors, and line colors come from hue). Each
row shows the category's current gap color as its placeholder and
writes `connection.dashAlternateColors` keyed by HUE value; an
edited row grows a "reset" button that removes the override
(clearing the text input does too). With no hue encoding
there's one line color, so a single "Gap color" row writes
`connection.dashGapColor` instead. The default gap color resolves
like AREA PATTERNS pick their ink — the palette's paired pattern-ink
options (`resolveDashGapColor`): per-hue-category
`dashAlternateColors` override (legacy visuals keyed by connection
group still resolve) → the single `dashGapColor` → the pattern
channel's per-category Ink color pick (`pattern.inkColors[patternValue]`)
→ the palette-paired pattern ink for the line's drawn color
(`inkForHueColor` against the same palette the hue scale used —
ordinal hue fields resolve from the ordinal palette) → the default
pattern ink (`defaultPatternInk`, theme-seeded, else built-in
near-black). Deliberately NOT the chart background:
background-colored gaps are indistinguishable from empty gaps.
Unchecked, no underlay renders, the swatch rows hide, and the line is
truly dashed with empty gaps. The stored value is tri-state: `null`
(default) = AUTO — gaps are filled, EXCEPT when the pattern encoding
maps the SAME field as the hue encoding (there the dash restates the
color split, so true gaps are the default and filling is opt-in).
Toggling the checkbox back to the auto value clears the stored choice
so the changed dot goes back out. Applies to scatter connection
polylines and area line-mode edges alike. The Interval line has its
own "Fill dash gaps" and "Apply pattern to range" (Pattern → Interval
line, on `channelConfigs.interval`): the same controls, per interval
mark, its gap fill off until checked (§4.2, "Interval line").

### 4.3 Shape, Saturation, Brightness, Opacity, Length, Angle, Size
Each channel exposes scaling controls (min/max), per-value overrides
where it makes sense, and any channel-specific knobs. Theme defaults
seed the ranges so new charts come up with sensible visuals. Every
thickness — outline, line, stem, segment, overlay strokes — is under
Size (§4).

**Unresolvable mapped values fall back to the channel default.** When
a color-pipeline channel (hue, saturation, brightness, opacity) is
mapped but a row's/slice's value can't resolve through its scale
(blank/NA cell, value outside the scale's domain), the mark renders
with that channel's DEFAULT — hue → the default fill, sat/bri → the
default saturation/brightness level, opacity → the default opacity —
exactly as if the channel weren't mapped. One convention across every
renderer, row-based and group-based alike. (Geo maps are the deliberate
exception: an unresolvable mapped measure there means "missing data"
and takes the no-data fill/pattern instead.)

**A Shape variable's glyphs cycle.** With a variable on Shape, its
levels take the six built-in symbols in turn by the order their values
first appear (circle, square, triangle, diamond, plus, star), starting
over past the sixth: the seventh level is a circle again, the eighth a
square. Custom glyphs never join the cycle. A level picked in the Shape
panel keeps its pick. The marks, the legend and the panel's per-level
rows all read this one rule (`shapeIndexForLevel` in lib/scales), so the
glyph a row shows selected is the glyph drawn for that level, whatever
the variable's type or the order its rows are listed in.

**Custom shape glyphs.** Every shape row (the Default-shape picker and
the per-category rows) offers the six built-in symbols plus the chart's
**custom glyphs** and a trailing **"+" chip** that opens an inline
editor: type a short text glyph (up to 3 characters — counted as
user-perceived characters, so one emoji is 1 — tinted by the mark's
fill color like a symbol) or **upload an image**
(downscaled to ≤128 px and stored as a data URL inside the visual;
rendered as-is — fill / outline / pattern encodings don't apply to
image glyphs, though opacity still fades them). Creating a glyph
selects it for the row that opened the editor; the glyph list is
shared chart-wide, so a glyph made on one row is a pick on every row
(but per-VISUAL — a new visualization starts with an empty list).
Emoji arrive by typing/pasting them directly, via the system emoji
picker, or via **`:shortcode:` expansion** (`lib/emojiShortcodes`, a
curated common set): a complete `:fire:` converts on the keystroke
that closes it, and a bare `:joy` left in the box converts when Add
is clicked. The input never truncates while typing — Add disables
(with a hint) when the resolved text exceeds the cap.
Internally shape references stay palette indices — index ≥
`CUSTOM_GLYPH_BASE` (1000, a fixed constant well past the built-ins, so
the palette can grow without shifting saved references; visuals v8→v9
rebased the old "6 = first custom" indices) points into
`ShapeConfig.customGlyphs` — so themes, saved visuals, and the
auto-cycle (built-ins only) are untouched. Deleting a glyph (× on the
chip) tombstones its slot rather than splicing, keeping other rows'
indices stable; anything still referencing the deleted slot falls back
to the circle. Custom glyphs render on chart marks (scatter/line
points, radar dots) and in the legends that show the shape encoding.

**Saturation / Brightness levels are ANCHORED on the palette color,
not absolute HSL components.** `0.5` (`MODULATION_ANCHOR` in lib/scales)
means "draw the base color exactly as the palette has it" — and returns
the base hex string untouched, so the legend's un-modulated swatch and
the mark's fill are literally the same color. Below 0.5 the component is
pulled toward 0 (grayer / darker), above it toward 1 (more saturated /
lighter), linearly on each side. The anchor is the same number for every
hue, which is the point: modulation used to ASSIGN the level onto the
HSL component, so it overwrote each palette color's own saturation /
lightness. Since every swatch has a different one, no level reproduced
the palette, and swatches outside the configured range were unreachable
at any level. Theme ranges default symmetric about the anchor
(0.15–0.85), so the middle of an even category spread draws the real
color with the outer categories bracketing it.

**Saturation / Brightness** follow the field's type, like Opacity and
Area do: a quantitative / temporal / numeric-ordinal field modulates
continuously and gets the min/max range editor; a categorical (or
non-numeric ordinal) field gets a **per-category level editor** — one
0–1 input per category, pre-filled with the even min→max spread the
renderer applies, each row individually pinnable
(`SaturationConfig.overrides` / `BrightnessConfig.overrides`, the same
storage the packed-circles derived panels use). Unset categories keep
the spread; the legend resolves through the same scale so it always
matches the marks.

In bar modes the **Length** panel swaps its inert px min/max range for
a **Bar gap** control (`LengthConfig.barGapPx`): the gap between bars
in PIXELS. Bar width is whatever remains of each category slot, so the
one value sets width and gap together. BarPlot converts the pixel gap
to d3's band-padding fraction per panel (p = g·n / (range − g), with
inner and outer padding alike), which keeps the gap uniform across
facet panels of different widths. Auto (stored as null, cleared via
the empty input or reset) is the proportional 15%-of-slot gap.
Histograms ignore it — their bars always abut — so the Length panel
shows no gap control there. What the Length panel offers is a declared mode trait
(`canvas.lengthRole`): `"mark"` (scatter — px min/max range when a
variable is mapped, the single default length when not),
`"measure"` (bars / areas — the variable IS the mark extent via the
axis scale), or `"none"` (pies, tile, hexbin, maps, the structure
layouts — the panel says the chart type doesn't draw length, instead
of showing scatter's inert default-length control).

With BOTH positions and Length mapped (no angle / r) the panel leads
with **Draw as** — a *Segments* / *Bars* toggle (`LengthConfig.render`,
absent = segments): Segments is the line-segment scatter, Bars the bar +
marks combo of §3.3. It shows on the segment scatter and on the combo
it turns into, never on plain bars (one position) or lone segments.
In the combo the panel then continues as a bar mode (Bar gap).

Whenever scatter draws line segments (a Length variable is mapped, or a
default length is set), the Length panel adds a collapsible **Segment
properties** subsection, modeled on Connection → Line properties:
- **Line cap** — a Round (default) / Square segmented toggle. Square
  maps to SVG's `butt` cap so segments end flush at their endpoints.
  (The intervals' strokes don't read it: the Interval line has a Line
  cap of its own, §4.4b.)
- A link to **Size → Segment**, where the thickness is: "— none —"
  shows one **Thickness** input (px, default 3; 0 hides the segments).
  Picking a categorical / ordinal variable under **Vary by** swaps it
  for one thickness row per level (in the Fields panel's level order),
  each seeded at the single thickness with a per-row reset. The stored
  `segmentThicknessField` IS the mode — no separate flag; "— none —"
  clears the field and the per-level map. Levels key on the stringified
  cell, like connection thickness.

The Length legend's segment swatches follow the single thickness and
the line cap (the swatch box grows with the stroke).

**Pattern on segments.** A line segment has no fill, so Pattern paints
it one of two ways (`PatternConfig.segmentPattern`, chosen by the
Pattern panel's **Segments** toggle — see §4.2): *Fill* strokes the
segment with the pattern tile (SVG lets a `<pattern>` paint a stroke, so
the capsule fills like a bar would, caps included); *Dash* makes Pattern
the segment's dash style, with the connection-line dash pickers. Absent
= auto: Fill once the base thickness (Segment properties → Thickness)
holds one full pattern tile, else Dash (`resolveSegmentPatternMode`).
The tile side the auto rule compares against is chart-wide
(`chartLevelTileSide`): the default pattern's tile at its Scale, or with
a pattern variable mapped the largest tile any category could draw, so
the toggle, the legend swatches and the marks all resolve the same way;
only a *Vary by* thickness re-resolves per segment. A legend-hover
highlight recolors a patterned segment as it does a patterned bar.

**Angle** on the polar modes (radar, pies) groups its controls under
collapsible subsections (all start collapsed), so the panel opens as a
short list of headers.
Pies lead with the Pie / Donut chart-type toggle above the sections.
- **Angle extent** — the **Min** / **Max** sweep in degrees (a gauge on
  pies, a partial dial on radar).
- **Spokes** (radar only) — the spoke count (quantitative / temporal
  angle; categorical angle always gets one spoke per category) and the
  spoke line's thickness / dash via the shared Spine control. Spoke
  color lives in the Color menu's Radar spine slot.
- **Spoke labels** (radar only) — the perimeter labels at each spoke:
  **Label angle** (rotation), **Label format** (the same preset dropdown +
  custom d3-format / d3-time-format box the x / y axes use),
  **Label every** N spokes (labels thin out from the first spoke; the
  spokes themselves all still draw), and **Distance** — px moved
  radially away from the chart (the layout shrinks the radar to keep
  pushed-out labels inside the cell); negative values pull the labels
  onto the disc, where they anchor so they read toward the center.
Angle mapped to mark rotation (e.g. on a scatter) has only the
Min / Max range, so that layout stays flat with no headers.

The **Size** panel additionally carries a **Scale by** choice
(`AreaConfig.sizeBy`) that applies everywhere the channel sizes marks
— scatter bubbles, geo bubble maps, packed circles:
- **Area** (default, stored as an absent key): value → circle AREA
  (radius ∝ √value via a power-0.5 scale). True proportions.
- **Diameter**: value → radius linearly. Exaggerates differences —
  legible on narrow-range data, at the cost of area honesty (a
  doubled value quadruples the ink). The size legend follows the
  same scale, so legend swatches stay consistent with the marks.

A NON-numeric ordinal Size variable sizes by RANK: the levels spread
evenly from the min to the max radius in their level order — the
Fields panel's pinned order when the user has set one (first level →
smallest, last → largest), else first-seen order (never smart-sorted).
Reordering the levels under Fields therefore re-ranks the marks, the
size legend, and the Size panel's per-category default sizes together
(`makeAreaScale`'s trailing `pinnedOrder`).

**Interval ends** (§3.3) works the same way over the variables at a
Segment's ends: Shape lists a glyph row per variable (custom glyphs
included), Size its "Size per category" rows, ranked From then To as
the levels are listed (variable names that all read as numbers size
continuously, like a numeric ordinal, and get the range editor
instead), Opacity, Saturation and Brightness one level per variable —
for the Fill and for the Point outline, whose "Vary by" lists it too —
and Size → Point outline one thickness per variable
(`shape.outlineWidthByValue`).

### 4.4 Connection panel
Connection is the line/area glue. The line's own controls (thickness,
smoothing, cap) appear once a line is drawn, and a note says how to draw
one until then; see the first rule in §4. Controls:

- **Line fill** ▸ "Fill area under line" (the Line / Area chart
  switch; radar's equivalent stays **Polygon** ▸ "Fill polygon") —
  visible whenever connection is mapped, except on a bar + line combo
  (it cannot fill under its line). Switching to Area swaps `y → length` so the existing
  area-detection fires, and sets `connection.fill = "area"`. Switching
  to Line reverses the swap. Auto-sets hue stackMode to "stack" when
  switching to Area.
- **Line thickness** — under **Size → Line** (a link here jumps to it):
  px, with a "Vary by" dropdown for a single value or one thickness per
  level of a variable. The floor is **0**, not a hairline: thickness is
  the switch, so 0 hides the line and leaves the points (and, in area
  mode, the fill) standing — there is no separate "show line" toggle.
  Per-value overrides clamp to the same floor (`MIN_LINE_THICKNESS` in
  `lib/connectionThickness.ts` mirrors the input's `min`).
- **Smooth line** — a checkbox plus an **Amount** slider (5–100%,
  shown only while the checkbox is on). One stored number,
  `connection.smoothing` in [0, 1]: checking the box seeds 0.6,
  unchecking writes 0, and the slider is the fine control (no separate
  boolean). Above 0 the polyline is replaced by a cardinal spline
  whose tension is `1 - smoothing` (`lib/linePath.buildLinePath`) — the
  curve still passes through every data point, but sharp turns round
  off and can overshoot slightly. Applies to scatter connection lines
  and area/line-mode layer edges; radar polygons ignore it.
- **Line cap** — a Round (default) / Square / Tick segmented toggle, for the
  OPEN ends of scatter connection polylines and area/line layer edges
  (dash segments included). "Square" maps to SVG's `butt` cap: the
  stroke ends flush at the endpoint's data position instead of
  extending half a stroke-width past it. "Tick" ends flush the same
  way and adds a perpendicular tick mark centered on each end of the
  line (the first and last point only — never at dash-run or range
  boundaries), in the line's own color, thickness, opacity and
  hover-highlight treatment: the whisker ends of a box-and-whisker
  plot, the ends of a range line. Picking Tick reveals a **Tick
  length** input (px); blank = auto, `max(8, 4 × line thickness)`,
  shown as the placeholder. Stored as `connection.lineCapTickLength`
  (`null` = auto). Ticks draw on line-mode layer edges only, never on
  filled areas. Radar polygons are closed, so caps never show there.
- **Show points** — `all`, `none`, `first-only`, `last-only`,
  `first-and-last`, `every-n` with stride N, or `custom` ("Custom Nth
  point"), which reveals a textbox of comma-separated positions along
  each line, counting from 1 at the first point (stored structured as
  `connection.pointIndices: number[]`). Custom adds no endpoint anchors
  and ignores positions past a line's end. The points are counted along
  the line; on a chart with intervals in its axis's data order, as the
  interval labels count them (§3.3). Drives marker visibility
  along each line — on filled area charts too, where the markers sit on
  each layer's top edge, styled by the Point fill / Point outline parts
  (§4.1; untouched = the line's color), above the fills (and, when stacked, above every separator). Filled areas
  saved before they drew points were set to `none` once (visuals v15,
  `hidePointsOnLegacyFilledArea`), so they look as they did.

Thickness, smoothing, and line cap share the panel's **Line
properties** subsection, which is shown in line and area modes only.

In the **structure modes** (packed circles / treemap / sunburst /
chord / sankey), connection is a structural key, not a drawn line, so
all line-styling sections stand down and the panel shows a
**Structure** section instead: a **Layout** radio (Packed circles /
Treemap / Sunburst / Chord / Sankey — §3.3) plus layout-dependent
fields. Tree layouts get the **ID column** select whose default "Auto"
shows what was detected (e.g. "Auto — using Child"), with "None —
group one level" and explicit columns as overrides. Flow layouts get
the **Flow to** select (same Auto pattern — "Auto — using Stop") and
the **⇄ Swap direction** button (§3.3; disabled while no target
resolves). A stored target equal to the connection field (reachable by
swapping, then remapping connection in the shelf) is treated as Auto
everywhere. Without a mapped connection the field controls give way to
a hint to map one (the Layout radio stays — it applies to the flat
signature too).

### 4.4b Interval panel
The Interval row's options panel (`IntervalOptionsPanel`). Unmapped, it
carries one line on what the row does. Mapped, top to bottom:

- **Draw as** — a segmented toggle (`Segmented`, the Length panel's
  Draw as control) over the choices that fit the intervals
  (`plan.options`, labels from `INTERVAL_DRAW_AS_LABELS`; §3.3 has what
  each draws and which fit). Up to five don't fit beside a label, so
  the row stacks: "Draw as" on its own line in the row-label style
  (bold and purple while edited), and under it the toggle spanning the
  panel, one line of buttons sharing the width (`fullWidth`), never
  wrapped onto a second line. Shown only when more than one fits, so
  never with Connection mapped (always a band). Stored as
  `channelConfigs.interval.drawAs` — absent = auto (error bars with
  both positions mapped, else bars), and never "band".
- **Width** (**Height** when the measure axis is X: the fat side runs
  across it) — a 0.25–3 × slider, shown for the kinds that have a width:
  the error bars' caps, a box, a bar, the ticks (`intervalHasWidth`);
  a band and a segment have none. It IS the measure axis's box width
  scale (`<axis>.distributionOverlay.boxWidthScale`, written by
  `withIntervalWidth`, which seeds an untouched axis config from the
  theme as the axis panel's own edits do) — the number that axis's
  Distribution → Box width sets for its computed box — so nothing new
  is stored. A reset link sits beside it while it isn't 1 ×. Its
  changed dot is the Interval row's: while the axis's own Distribution
  is not a box (so its panel shows no Box width), the measure axis's row
  and its Distribution section leave the scale out of their dots
  (`axisConfigForDot`); with the computed box on, it counts there too.
- **Line cap** — the Interval line's ends, a **Round** (default) /
  **Square** segmented toggle: the same two choices, control and
  wording as Length's segment Line cap (§4.3; Connection's Tick cap
  isn't offered — an error bar's caps already are its ticks). Its own
  setting, as Length's and Connection's caps sit in their own panels:
  `channelConfigs.interval.lineCap`, absent = round (Round stores
  nothing), so an untouched chart draws as before. Square is SVG's flush
  (butt) end: the stroke stops at its end point instead of rounding half
  a stroke past it, its dash ends included. Shown ONLY where the
  Interval line has FREE ends (`intervalLineCapShown`):
  - **Error bars** — each cap's tips, and a thick bar's two ends (with
    two or three intervals the thick bar has no caps). The stems' own
    ends sit inside their caps.
  - **Ticks** — the high–low line's two ends and each open / close
    tick's outer end.
  Hidden — and a stored pick ignored — where it would change nothing:
  **Segment** (its line ends at its two end points, under them; it stays
  round), **Box** (a closed outline; the whisker stems meet the body and
  their caps, and the box draws SVG's flush ends, as the computed box
  does), **Bars** (a closed outline) and a **band** (no line). The
  label turns bold and purple off Round, and the Interval row dots for
  it while the control shows. The legend's line samples take the same
  cap (§8).
- With **Two variables…**: one group per stored pair, in stored order,
  headed **Interval N** and the role its STORED position gives it in
  what the chart draws ("Interval 1 · Box", "Interval 2 · Whiskers"; a
  third under Box or Ticks reads "Not drawn"). A pair still missing a
  side (or a side no longer quantitative), or any pair while nothing
  draws, shows no role — and keeps its slot: the pairs after it keep
  theirs ("Interval 2 · Whiskers" while Interval 1 is re-picked or its
  type was changed). Each group has a ×
  remove button and **From** / **To** dropdowns over the quantitative
  variables; neither side offers the other side's variable, and a
  picked variable whose type was changed stays listed so it shows.
  Removing an interval moves the ones after it up a role; removing the
  last returns the row to "— none —". Each group has a divider above
  its heading, except the first when nothing sits above it.
- **+ Add interval** — the right-aligned link, adding an empty pair;
  hidden at three (`MAX_INTERVALS`) and never offered with a single
  variable (the two shapes are exclusive).
- **Help** — what the intervals span: "Runs from rate minus margin to
  rate plus margin." for a single variable, "Each interval runs from
  its From variable to its To variable along the Y axis." for pairs.
  Then where the intervals are STYLED, as jump links: the panel has no
  color, opacity, pattern or thickness of its own (its one styling
  control is the Line cap above). Every Draw as is
  styled by the intervals' two parts, items of the menus that style
  parts (§4), and the help links the ones this Draw as draws:
  - **Interval fill** — a band's, a bar's or a box's body: **Color →
    Interval fill** (with "Vary by", a palette and per-value picks),
    **Opacity → Interval fill**, **Pattern → Interval fill** (§4.2),
    and its Saturation / Brightness.
  - **Interval line** — error bars and their caps, a Segment's line,
    the Ticks, a box's outline, whiskers and median, a bar's outline:
    **Color → Interval line**, **Opacity → Interval line**, **Pattern →
    Interval line** (its dash), **Size → Interval line**, and its
    Saturation / Brightness.
  So a band links the fill's items, error bars, a segment and ticks
  the line's, and bars and a box both. A Segment's ends are points,
  alike untouched; the help links **Color**, **Shape** and **Size** and
  names the other point menus, their outline included, where "Interval
  ends" gives each end the look of its variable (§3.3). Under Box the measure position draws as each box's median
  line.
  Untouched, both parts follow the Color variable (§4.1,
  "Color-following slots"), so a chart looks as it did when each Draw
  as wore the styling of the mark it resembles: error bars, segments
  and ticks in each point's color at 3 px, a bar's or a box's body in a
  pale version of its outline's color (so a box's median and the points
  on a bar stay visible), a band in its line's color — the theme's pale
  twin where it has a fill palette — at 0.3, a candlestick colored per
  row by its Color variable. With nothing on Color, a theme that sets
  its own Interval line or Interval fill color (§12) draws that part
  in it instead (§4.1). Several intervals share the two parts
  until one varies by **Intervals** (§3.3); untouched, a thick error bar
  differs from a thin one only in width (2.5 ×).

While the intervals draw nothing (`intervalInertReason`), Draw as,
Width and Line cap are hidden — not shown disabled — and the help says why instead
(`INTERVAL_INERT_HELP`): the chart type draws no intervals; no X or Y
position is mapped; both are mapped and neither is quantitative; a
single variable has no measure position to sit around; the single
variable is no longer quantitative ("Pick a quantitative variable to
draw the interval. The variable picked isn't quantitative."); or no pair has
both sides picked yet (what the panel shows right after Two
variables…) — a side whose variable is no longer quantitative counts
as not picked, so the help adds "Both must be quantitative." The From
/ To pickers and "+ Add interval" stay: they are the encoding itself.

Every edit goes through `lib/intervalEncoding.ts` (`withSingleInterval`,
`withIntervalPairsEntered`, `withIntervalPairSide`,
`withIntervalPairAdded`, `withIntervalPairRemoved`,
`withIntervalDrawAs`, `withIntervalWidth`), the same functions a chart
spec's settings patch runs through (`intervalSettingsEffects`: sent
pairs clear the single variable; a side that isn't a quantitative
variable, more than three pairs, the same variable at both ends, or a
Draw as that doesn't fit are reported as problems). The Line cap, and
the Interval line dash's range and gap fill (§4.2), go through
`withIntervalLineSettings` (lib/intervalLineStyle), which stores them
sparsely — a value at its untouched state (Round, unchecked, no gap
color) drops its key — for the panels and a settings patch alike. The row and the
pairs are the encoding: picking them clears the quick start's
"untouched scaffold" flag, like any shelf pick, and never lights the
row's changed dot (as with Facet). Draw as and Width do (§4.6). The
measure axis's own row gets an options panel even with no variable
mapped (§5.1).

### 4.5 Facet panel
The Facet row's one options panel. Unmapped, it carries only the
map-a-variable hint. With a single variable (`facet`) it shows the
**wrap** body below (Dimension, the axis subsections, Panel spacing
and sizing); with Two variables… (`facetRow` / `facetCol`) the
**two-variable** body: the Row / Column pickers, the Rows
subsection (y / r axis), the Columns subsection (x / angle axis), then
Panel spacing and sizing with both
gaps, both panel dimensions, Hide empty panels (§4.5a) and the titles
link. Share modes, sizing, gaps, panel size and the range editors are
the same `FacetConfig` either way. Controls:

- **Rows / columns** — explicit grid dimensions. Max for each is the
  number of levels in the facet variable.
- **Share axes** — separate segmented toggles ("Share X axis" / "Share Y axis";
  polar: "Share R axis" / "Share Angle axis") for sharing the x-axis or
  y-axis across panels in the same row or column. When shared, all axes have
  the same extent; tick labels render only on one row / column edge.
  Default is shared. Only for axes the mode draws (`canvas.cartesianAxes`
  — radar / pies swap in R / angle pickers; maps and the structure
  layouts draw no axis, so their facet panel has no share rows or range
  editors, only the panel size inputs). The two-variable body carries
  the "Rows" and then the "Columns" subsection — the share modes are
  grid-wide bits. Pie rows have no axis: a one-line hint stands in for
  "Rows" and "Columns" still renders.
- **Size row heights / column widths by category count** — when
  checked, panels with more categories on the relevant axis get
  proportionally more height / width so categories stay evenly spaced
  across every panel. Labeled "Size panel heights / panel widths by …"
  when there is only one row (column). Shown when it
  can change anything: Share = None with 2+ panels, or Per row / Per
  column in a 2D grid; hidden under All panels (every panel identical).
  Under None, panels side by side can differ in height: the row takes
  its tallest panel's height and shorter panels sit inside it,
  bottom-aligned so the x axes share a baseline (columns mirror this,
  left-aligned). The panel's title moves down with it.
- **Size row heights / column widths by unit range** — same idea, but for
  quantitative axes: panels with a larger axis range get proportionally
  more space. E.g. panel A's y is 0–10 and panel B's y is 0–20 → B is
  twice as tall, whether they're stacked or side by side. The range is
  the axis as DRAWN (the auto-fit ends rounded outward to the tick grid,
  a pinned end exact), so one unit is the same number of pixels in
  every panel and a given tick value sits at the same height across
  the row. Same gating.
- **Axis range** — Min / Max inputs for the continuous axis (titled
  "Y axis range", "Angle axis range", …), shaped by
  its share mode: one overall range under "All panels", one per row /
  column under "Per row" / "Per column", one per panel under "None"
  (wrap mode keys these by facet value in `panelAxisOverrides`; the row
  / column panels list the rendered panels, labeled "row · column", and
  store each one's bounds under its row value and then its column value
  in `gridPanelAxisOverrides` — two keys, never a joined one — and with
  a single panel across the other direction the per-row / per-column
  editor already IS per panel). The rule across wrap, row, and column
  panels:
  a continuous axis (quantitative or temporal — never categorical /
  ordinal) can always be bounded, shared or not. Blank = auto-fit; a typed
  bound is kept exact (no `.nice()` rounding). The editor gates on the
  field the axis ACTUALLY reads — a vertical bar's y axis is its
  Length measure, so the editor shows even though Y position is empty,
  and a bar/area measure axis always counts as continuous (a
  histogram's count axis has no field at all). The size-by-unit toggle
  keeps the raw position-encoding gate, since its weights read that
  field.
  **Replace ticks**: every cartesian range entry (overall, per row /
  column, per panel) has a "Replace ticks" checkbox under its Max.
  Checking it opens a **Ticks at** box (comma-separated values; dates on a
  date axis) whose values REPLACE the tick layout of the panels that
  entry covers — the automatic ticks and the X / Y Custom breaks alike,
  unlike those breaks, which add to the automatic ticks. "Match tick
  count" gridlines follow the replaced ticks; values outside the panel's
  range aren't drawn (all outside → no ticks). Checked with the box
  empty = the normal layout. Stored on the same entry as the bounds —
  `ticks` on the overall / per-row / per-column entries, `xTicks` /
  `yTicks` on a per-panel one — with the same precedence; unchecking
  removes the list (and an entry left empty). The layout solver
  measures the replaced labels for the axis margin. Polar R ranges
  don't offer it.
  **Replaced ticks show the values typed.** Under a Format with fixed
  decimals, a replaced tick the format would round prints with just
  enough extra decimals to show it, and no label gains a zero it doesn't
  need: Format `.0%` with ticks 0, 0.005, 0.01, 0.015, 0.02 reads 0%,
  0.5%, 1%, 1.5%, 2% (not 0%, 1%, 1%, 2%, 2%). A label never drops below
  the format's own decimals (`.1%` with 0.0125, 0.02 reads 1.25%, 2.0%),
  and at most six decimals are added. This applies only to the panels
  the Replace ticks entry covers: every other panel keeps the Format
  exactly as set, and tooltips and data labels are unchanged. Formats
  that follow the value (Auto, Literal, dates, significant-digit types)
  already print replaced ticks at their own precision.
- **Horizontal gap / Vertical gap** — the distance in px between
  neighbouring panels' plot areas (default 60). **0 means the plot areas
  touch**; negative values slide them over each other (ridgeline plot
  territory). Tick labels, axis margins and panel titles that sit between
  two panels live inside this distance, so a gap narrower than them lets
  them overlap the neighbour — with one exception: where one panel's tick
  labels and the next panel's title would land on each other (panels
  with their own x axes), the gap is widened until both fit. Text is
  never drawn over text unless the gap is negative (LAYOUT.md §10).
  When the last row is short, the columns that end a row early draw
  their tick labels there; every row gap is then widened by the same
  amount, so the rows stay evenly spaced (shared x axis or not).
  Panels expand or contract to keep the total
  layout area constant down to 0; below 0 they keep their touching size
  and only overlap. (Before 2026-10-20 the gap ran between whole cells,
  plot plus axis chrome; saved visuals and imported bundles move onto the
  new measure by adding 30px — visuals v8.)
- **Edit facet titles →** — the last item of the Facet panel's "Panel
  spacing and sizing" subsection (both bodies): a right-aligned
  text link that jumps to Titles → **Facet titles** (in a grid split,
  the first of the "(row)" / "(column)" / "(panel)" subsections that is
  rendered). It opens the Titles section and that subsection and scrolls
  it into view; if the target subsection isn't rendered (its Titles
  shown box is off) it opens Titles and scrolls to the section instead.
- **Panel order** — custom ordering of panels by the facet variable's
  levels.

### 4.5a Hide empty panels (facet grid)
The Facet panel's two-variable body carries a **Hide empty panels**
checkbox in its "Panel spacing and sizing" subsection — one config bit
(`FacetConfig.hideEmptyPanels`), shown only when BOTH `facetRow` and
`facetCol` are mapped (the row × col cross-product is the only source
of empty panels). Pie mode included:
the "no row axis" hint replaces only the Rows subsection,
not the Panel spacing and sizing block.

Default off. Off — or on with no empty cross-product cell — the grid
renders as always: full cross-product, top and left header strips, no
per-panel titles. When the toggle is ON and at least one row × col
combination has no data, the empty cells are dropped and the
survivors compact (`compactNonEmptyGrid` in
`lib/resolveFacetPanels.ts`). The layout adapts to how evenly the
survivors distribute:

1. **Columns even** — every column has the same non-empty count →
   columns compact into a dense grid. The top (column) strip
   survives; each panel gets a per-panel title showing its ROW value.
2. **Rows even** (columns uneven) — the mirror image: the left (row)
   strip survives; per-panel titles show the COLUMN value.
3. **Neither even** — survivors flow row-major (original grid
   traversal order) into a near-square wrap grid (the same auto shape
   as wrap-mode facet). NO strips; each panel's title combines both
   values as "row · col" (space-middot-space separator).

Tie-break: when both directions are even but the grid isn't full
(e.g. a pure diagonal), columns win. The all-empty degenerate case
(possible when a facet level's partner-field values are all null)
falls back to the normal uncompacted grid, same as the fully-dense
no-op case.

Invariants that hold under compaction:

- **Panel keys stay `${rowValue}|${colValue}`** in memory — the
  `data-panel` selectors and the key every scope check matches against
  are unchanged. (What is SAVED for a grid panel is its `{ row, col }`
  pair — see "Saved keys are structured" under storage — which maps
  onto that key.) An annotation scoped to a dropped panel simply
  doesn't render.
- **Share groups and per-row/col axis overrides key on ORIGINAL facet
  values, never layout position.** With shareY = "Per row", two
  panels sharing a facet-row value share their y domain even when
  compaction places them at different layout heights. (PlotCanvas
  routes every such lookup through `panelFacetValues` /
  `panelGroupKeys`.)
- **Per-panel titles reuse the wrap-mode facet-label band** and are
  styled by the Labels panel's **Panel titles** row — a dedicated
  `facetPanelTitle` font slot that layers over `facetTitle` the same
  way the per-strip Column/Row title slots do. Font, alignment, and
  offset each fall back to the facet-title setting when unset, so an
  untouched Panel titles row leaves the titles looking exactly like
  `facetTitle` (pre-existing visuals unchanged). The per-strip
  row/col title fonts never apply here, and wrap-mode per-panel
  labels keep using `facetTitle` directly — `facetPanelTitle` styles
  ONLY these compact-grid panel titles. The row is gated on the
  hideEmptyPanels CONFIG bit (matching the checkbox), not on the data
  actually having empty cells, so it doesn't appear/disappear as the
  data changes.
- The surviving strip is the only strip the solver reserves space
  for; a suppressed left strip leaves no width gap (see LAYOUT.md).

Known limitation (pre-existing across the cross-product machinery):
facet values containing a literal `|` can alias panel keys; under
compaction a collision would silently overwrite an entry in the
compact panels record.

### 4.6 Change indicators (the "dot trail")
Every encoding row and its panel show where the user has deviated from
the defaults, so it's obvious at a glance what's been customized —
and the indicators form a trail the user can follow down to the exact
setting:

- A small **dot** on the encoding row's settings chevron means
  something inside that panel differs from its default.
- Inside the panel, the same dot appears **after a subsection's
  header** when a control in that subsection is changed.
- The individual changed control's **label turns bold and purple**
  (the accent color), pointing at the exact setting that was altered.

"Default" means whatever the control shows untouched — usually the
active theme's value, or a built-in default for things not stored in
the theme (e.g., stacked-vs-overlay, line-vs-area). The comparison is
**live against the current theme**: switching themes re-evaluates every
dot. The same comparison decides what a theme switch restyles (§12): a
theme-driven control with no dot follows the new theme; one with a dot
is the user's pick and keeps its value. Mapping a field to a channel is
NOT a change (no dot) — only customizing a setting is. Chart-type
toggles (line ↔ area) DO count. So the Facet row never dots, and the
Interval row dots only for its **Draw as** — a pick that draws and
differs from the auto choice (`intervalDrawAsEdited`) — its
**Width** while the panel shows it and it isn't 1 ×, and its **Line
cap** while the panel shows it (error bars, ticks) and it isn't Round,
never for its variable or its From / To pairs. Width is stored on the measure axis's
config, but that axis's row does not dot for it: nothing in the axis's
panel shows it — unless the axis's own computed box is on, whose Box
width is the same number, and then the axis row dots for it as well
(`axisConfigForDot`). The intervals' styling dots where it is set: the
Interval fill and Interval line items light their own subsection and
their menu's row (Color, Opacity, Saturation, Brightness, Pattern,
Size) as every part does — a stored Interval color is always an edit
(nothing that says only the Color-following default is stored), the
Interval fill's opacity is measured against its Draw as's level, and
the Interval line's thickness counts once it has its own or varies by a
variable (Intervals included), and its dash once it has one or its Vary
by is off Auto. A computed violin / box switch stored on an axis where no
violin / box can draw — the category axis, left over from swapped axes —
shows no control and draws nothing, so it lights neither that axis's
row nor its Distribution section (`axisConfigForDot`, asking the same
`computedOverlayHost` gate the menus do); the stored value is kept.

A row's dot counts only what the current chart shows. A setting that
styles a part the chart does not draw — a line thickness or cap with no
line, a point size with no points, an angle where nothing turns — is
not counted (the panel shows no control that could clear it), and
neither are leftover per-part targets. A setting dots the row it is
EDITED under, wherever it is stored: every thickness lights **Size** (the
outline's is stored on the shape config, the line's on the connection
config, the segments' on the length config, the regression line's on the
x-axis config), and the line's cap and smoothing light **Connection**. The per-part
targets of the Color, Opacity, Saturation and Brightness menus (a Line
color, a Point outline opacity, …) are stored per part, and a part's
stored target outlives a change of chart type: a recolored Line stays
in the saved chart when it becomes a bar chart. Nothing draws it there
and no control can clear it, so it does not light the dot
(`offeredTargets` in `lib/markParts.ts`, the same list the panels
render from). It lights again if the chart goes back to a type that
shows that part.

**Reset links.** A changed setting carries a small **reset** link that
puts it back to its default, and the link sits **to the right of the
setting, on the same line** — never on a line of its own under it, and
never one link at the bottom of a panel for everything above. It shows
only while the setting differs from its default.

- A number box, a color, a slider: the link ends the row (`Slider` takes
  `onReset`; a number or color sits in a row with its `ResetLink`). The
  two ends of a range (Min, Max) are two settings, each with its own.
- A row of swatches (a shape, a pattern, a dash): the link follows the
  last swatch, on the swatches' line.
- A per-category Pattern block (the category's name in the label
  column, its swatches starting on the name's line): the link follows
  the last swatch, like any swatch row, and resets everything picked
  for that category (pattern, ink, scale, rotation; or the dash and its
  custom dasharray).
- A per-category block whose swatches fill the lines under the
  category's name (Shape): the link is on the name's line, at its right
  end, and resets everything picked for that category.
- A hand-built gradient is one setting — its stops come and go, so no
  stop has a default of its own — and its link sits on the Palette row.
- Switches, checkboxes, choice buttons and dropdowns have no link: using
  them again puts them back.

**Dividers.** The gray hairline inside a card breaks a long run of
settings into a few general groups. It is **never drawn around a single
row**: a plain divider has at least two rows of settings on each side.

- Rows that come and go decide it. A switch that reveals more rows
  (Border, Confidence interval, Line per group, Show points (rug)) is one
  row while off and sits with the rows above; switched on, it and its
  rows are a group and take the divider (`rowGroup(on)` in
  `components/ui/rowGroup.ts`). Position and arrangement is Position with its
  X and Y / Legend width and height / Orientation and columns.
- A group with its own heading (Margins, Tick marks, Adjust position,
  Placement) keeps its divider however short it is: the heading is what
  makes it a group.
- A row opened to show settings of its own (a title's font settings)
  ends them with a divider when another row follows; closed, the rows
  are one line each with no divider between them (`.vc-open-block`).
- Nothing puts a divider at the top of a card or over a line of help
  text.
- One exception, kept on purpose: the color rules keep the line above
  "+ Add color rule" (and "+ Add text color rule") even before a rule
  exists, where the link is the block's only row.
- A second, asked for: an axis's **Label every tick** checkbox keeps
  the line above it while it is the block's only row (checked).
- A third, asked for: the Legend panel's **Format legends separately**
  checkbox keeps the line above it at the bottom of "Legends shown",
  alone or with "Combine legends with same variables".

`e2e/sweep/dividers.sweep.ts` checks this in the browser: on every panel
of every sample chart it changes every setting and, after each change,
counts the rows on each side of every divider.

The browser audit `e2e/sweep/resets.sweep.ts` checks this where it can
be seen: on one chart of every type it changes every control in every
options panel and sidebar section, measures where each reset link sits,
and fails if one is on a line of its own.

### 4.7 Sidebar sections: open / closed and section color

The editor sidebar is a stack of named sections (Data, Fields,
Encodings, … Accessibility; `components/ui/AsideSection.tsx`). A click
on a section's name opens or closes it. Which sections are open is
remembered on this browser, by section name, across reloads and
visualizations (`sidebarCollapsedAtom`).

**Section color.** A person can give any section a color of their own
in place of the purple. Pressing and holding a section's name for about
half a second (a thin bar under the name fills while the press is held)
opens a small **Section color** popover under the name with seven round
chips: Purple, Bright blue, Emerald, Orange, Hot pink, Maroon, Black,
the current one ringed. Picking one recolors that section — its name,
chevrons, option boxes and helper text — and closes the popover; Purple
puts the section back to normal. Field-type badges in Fields keep their
own colors whatever color Fields is given.

- A quick click still only opens or closes the section, and a hold never
  also opens or closes it on release. Moving the pointer more than about
  10 px, leaving the name, or letting go early calls the hold off.
- The section's context menu opens the same popover — right-click, the
  Menu key or Shift+F10 — instead of the browser's menu. Opened from the
  keyboard, focus lands on the current color's chip; the arrow keys, Home
  / End and Tab move between chips, Enter or Space picks, and Escape
  closes the popover and puts focus back on the section's name.
- A press anywhere outside the popover, or Escape, closes it without a
  change.
- The choice belongs to the person, not the visualization: kept on this
  browser across reloads, applied to every chart they open, in step
  across tabs, in both browser-local and server mode. It is not saved with
  a visualization, not part of undo, and never sent to the server
  (`sectionTintsAtom`, localStorage `vis-components:sectionTints`, keyed
  by section name; purple is stored as no entry, and a value it doesn't
  recognize reads as purple — `lib/sectionTints.ts`).

---

## 5. Axes, scales, gridlines

### 5.1 Per-axis panel
The X-axis and Y-axis panels (under Encodings) configure the settings
below. An axis with no variable gets its panel where it still draws
from data: a bar chart's measure axis (the Length variable's), a
histogram's count axis, and an **interval's measure axis** (§3.2 —
`x + interval` draws a Y axis from the intervals' own values). The
interval's reads as quantitative — Count, Label format, Min / Max,
Custom breaks — but offers no Distribution or Regression (it has no
variable of its own to summarize or fit), and it gets its panel only
while the intervals draw (not while a pair is still missing a side).

- **Side** (Spine section, first row; shown only when the chart mode
  draws that cartesian axis) — which plot edge the WHOLE axis sits on:
  **Bottom** (default) / **Top** on the X panel, **Left** (default) /
  **Right** on the Y panel. The spine, tick marks, tick labels and axis
  title move together; the layout solver moves the axis chrome (the
  tick-label band and the shared title's reserve) to that edge, and a
  faceted chart draws its shared axis on that edge's row / column (the
  TOP row for a top x axis, the RIGHTMOST filled panel of each row for
  a right y axis). Gridlines stay at their data positions, and "Set
  spine at 0" still moves only the spine. Tick labels keep their
  natural alignment relative to the axis — a right-side y axis
  left-aligns them, and rotated x labels on top flip their anchor so
  the text still leans away from the axis; a right-side y title stays
  rotated -90° (reads bottom-to-top on both sides, so its alignment
  means the same thing). Title and tick-label "Adjust position" nudges
  keep their screen-coordinate meaning, so "away from the plot" is up
  for a top axis and right for a right axis (LAYOUT.md §8, §17).
  Stored sparsely as `AxisConfig.side` (only `"top"` / `"right"`;
  absent = the default edge; `axisFlipped` resolves it). Not themed.
- **Spine** — color, thickness. **Set spine at 0** (checkbox): moves
  THIS panel's own spine — the same line the Color/Thickness rows
  style — to the PERPENDICULAR scale's zero instead of the plot edge.
  On the X panel the horizontal spine drops to y = 0; on the Y panel
  the vertical spine moves to x = 0. Shown only when the perpendicular
  position variable (its direct field, or the `length` measure when
  that axis is the implied measure axis) is quantitative with data
  below 0, or the chart's intervals run along the perpendicular axis
  and reach below 0 (with or without a variable on that axis) — or
  while already checked, so it can always be unchecked;
  hidden on the histogram count axis (the binned perpendicular axis is
  bands, so 0 has no pixel). Only the spine line moves; ticks, labels,
  and title stay at the edge (and the edge-anchored ticks drop their
  spine-thickness inset, since there is no spine stroke at the edge to
  clear). The spine-replaces-coincident-gridline rule (below) tracks
  the moved position: the gridline at the zero crossing is dropped,
  and the plot-edge gridline comes back. When 0 falls outside the
  perpendicular resolved domain (e.g. a pinned min above 0), the spine
  falls back to the plot edge rather than vanishing. Stored as sparse
  `AxisConfig.spineAtZero` on the axis whose spine moves; resolved in
  `components/viz/coords/cartesian.tsx` (the only place holding both
  scales), so it applies to every cartesian renderer and faceted
  panels alike. Cartesian only — radar/polar axes never see it.
- **Tick marks** — color, thickness, length (Ticks section). Where the
  rows sit below other controls (the chord ring axis), they open with a
  standard "Tick marks" group header behind a divider.
- **Ticks + Scale: count, min / max, custom breaks** — the **Ticks**
  section holds the tick density (**Count** picks the automatic tick
  density, 0 = no automatic ticks) and the Tick marks rows. The
  **Scale** section, right after Ticks and before Tick labels, holds
  the domain controls: **Min** / **Max** (continuous axes; blank =
  auto-fit — no separate "Scale range" heading, the section title
  names it), **Custom breaks**, and the mirrored-axis group below. It
  carries its own changed dot (min / max, custom breaks, mirror
  settings) and is omitted when none of its groups apply (e.g. a
  categorical axis that can't be mirrored). **Custom breaks**
  (continuous axes only) pins extra
  ticks at listed positions, ADDED to the automatic layout — set Count
  to 0 and list breaks for fully custom ticks. Breaks outside the axis
  range are dropped, and a break coinciding with an automatic tick
  draws once. Tick labels simply follow the ticks — every tick gets a
  label; there is no separate label-position control.
  **Scale range and breaks on a faceted visual**: the X / Y Scale
  section's Min / Max is the global default for every panel; a range set in the Facet
  panels (overall, per row/column, or per panel) overrides it for the
  panels it covers. The help text says so while the visual is faceted.
  Custom breaks apply to every panel, except one whose facet range entry
  has Replace ticks checked — those replace the panel's ticks outright.
  **Count composes with Min / Max**: while the domain is auto-fit
  (either bound blank), Count is a density hint and the ticks snap to
  round "nice" values, so the exact number may differ. Once BOTH min
  and max are pinned (Scale Min / Max, or a facet range override), the
  axis lays out exactly Count evenly spaced ticks from min to max
  inclusive — 0.04–0.24 with Count 6 gives 0.04, 0.08, 0.12, 0.16,
  0.20, 0.24 — and "Match tick count" gridlines follow the same
  layout. Exception: while Count is still at its default (5, never
  touched) and the round "nice" ticks already land on both pinned
  ends, the axis keeps those nice ticks, so a facet panel pinned to a
  sibling panel's auto range shows the same breaks as that sibling.
  Second exception: the ticks never land on a value the tick Format
  can't show. With a fixed-decimal format (whole percents, `.1f`,
  `,d`, a K / M / B scale), an even tick between two showable values
  would print as a neighbor it isn't: 12%–16% with Count 4 steps by
  1.33 points and would read 12, 13, 15, 16 at even spacing. The ticks
  then step by a whole number of the format's smallest step from min,
  with the tick count nearest Count (12, 13, 14, 15, 16), so the axis
  may draw a tick more or fewer than Count. Auto, literal and
  significant-digit formats follow the value and keep the even ticks.
  On a DATE axis the even ticks snap to the calendar unit the
  step reads as (year starts for a ten-year step, month starts for a
  six-week one, midnight for a daily one), so 1949–2019 with Count 8
  reads 1949, 1959 … 2019 rather than the stray hours leap days would
  leave. The ticks step by a WHOLE number of that unit from the first
  boundary after min (1950–2019 with Count 8 reads 1950, 1960 … 2010,
  2019, never 1980, 1989, 1999 from rounding each tick), so a date axis
  may draw one more or one fewer tick than Count; an END within a hair
  of a boundary snaps onto it, a deliberate mid-year end keeps its own
  value. Typed and picked dates (min, max, Custom breaks) are
  local-calendar days, the same clock the axis ticks on. Date bounds
  are entered as YYYY-MM-DD or picked from a small calendar whose
  Month and Year are SEPARATE dropdowns over a day grid (never the
  browser's one long "Month YYYY" list). The dropdowns set the bound
  straight away: with a date set they move it to the same day of the
  chosen month / year (clamped to the month's length); on a blank
  field the picker opens on January of this year and a choice sets
  the 1st of that month. A day click refines the day. A blank clears
  the bound. Pinned bounds are also respected exactly on bar / area
  measure axes (the auto-fit rounding-outward applies only to blank
  ends).
- **Use a mirrored axis** (Scale section, its own ruled mini-section
  below Custom breaks; bar charts' IMPLIED measure axis only — the
  field-less position axis the `length` measure feeds, so the X panel
  on horizontal bars and the Y panel on vertical ones). For opposed
  counts that are NOT negative — expenses vs. profit, covered vs.
  out-of-pocket, a population pyramid — the axis runs through 0 and a
  two-option **Direction** variable sends each row's bar to one side:
  the variable's FIRST level (pinned Fields order, else first-seen)
  draws on the negative side (left / down), the second on the positive
  side; the helper text names which is which, and reordering the
  levels under Fields swaps them. Only variables with exactly two
  distinct values are listed (a chosen variable that stops qualifying
  stays listed, disabled, so the picker never goes blank). The sign is
  applied at render time
  (`applyMirrorSign` negates the negative level's measures before
  aggregation, and the diverging-stack ledgers do the rest), so the
  data stays positive and every displayed value — tick labels (the
  format spec applies to the magnitude), data labels, tooltips — shows
  the magnitude. While on, **Left max / Right max** (Lower / Upper on
  a vertical measure axis) replace Min / Max: each pins how far its
  side extends (blank = auto-fit from that side's data), and a
  mirrored **Custom breaks** box replaces the plain one — each
  magnitude pins a tick on BOTH sides (`50, 100` → ±50, ±100), still
  additive to Count. Faceted panels sharing the measure axis share the
  mirrored floor / ceiling (`mirrorRows` in `shareScales.ts`). The
  category axis's Spine section offers "Set spine at 0" while the
  perpendicular axis is mirrored. Stored as sparse
  `AxisConfig.mirror` (`MirrorAxisConfig`); unchecking clears it. With
  the box checked but no valid direction, bars render unmirrored and
  only the side maxes apply. Gated on the `canvas.supportsNegativeMeasure`
  mode trait — the flag is inert on every other renderer, and the
  section stays visible while checked so it can always be turned off.
- **Gridlines** — enabled toggle, color, thickness, custom count
  (default: match tick count). "Match tick count" follows the
  AUTOMATIC tick layout only — the Scale section's custom breaks get
  no gridlines of their own. **Custom breaks** here (continuous axes
  only) pins extra gridlines at listed positions, drawn in addition
  to the automatic lines (match-tick or explicit count); a break that
  coincides with an automatic line paints once. **The spine replaces a
  coincident gridline**: this axis's gridlines run parallel to the
  opposing axis's spine, so one can land exactly under it (an
  x-gridline at the left spine, a y-gridline at the bottom spine) and
  the translucent gridline antialiases against the spine edge into a
  blurry double line. Whenever the opposing spine is visible
  (thickness > 0), any gridline its stroke covers is dropped — the
  spine draws there instead. The test compares the gridline against
  the opposing spine's drawn position (the plot edge, or its zero
  crossing under "Set spine at 0"), and the tolerance is half the two
  strokes' combined width. Cartesian coordinates only (`Axis`'s `opposingAxis`
  prop, passed from `components/viz/coords/cartesian.tsx`); polar and radar axes
  have no opposing spine.
- **Adjust position** (end of Tick labels, behind a divider) — X / Y
  pixel nudge that moves the TICK LABELS only. The control sits in the
  Tick labels section, so nothing else follows it: the spine, tick
  marks, axis title, and gridlines all stay where they were. Same
  input convention as the data-labels nudge: positive X = right,
  positive Y = up (stored in screen coords, sign flipped at the input
  boundary). The legacy perpendicular `offset` field is read while the
  new `offsetX`/`offsetY` are unset and cleared on their first write.
  The radar **R** panel has the same control: it moves the r-tick
  labels along the 12 o'clock spoke, and the rings and spokes stay put.
  X and Y each carry their own reset link, shown only while that value
  is non-zero; resetting one keeps the other's nudge.
- **Label every tick** (end of Tick labels, after Adjust position,
  behind a divider) — a checkbox, checked by default, on a continuous
  (quantitative / temporal) x or y axis. Unchecked, a **Label every N
  ticks** number (2 and up, starting at 2) appears: every tick mark
  still draws and only every Nth tick keeps its label, so an axis can
  show more ticks than labels. Stored as `tickLabelEvery` (absent =
  every tick); checking the box again clears it, which is why the
  number has no reset link. Which ticks keep their label
  (`lib/tickLabelEvery.ts`): evenly spaced numbers count from ZERO, so
  the labels land on round values (ticks 5 apart, every 2nd → 0, 10,
  20, wherever the axis starts); dates, and ticks made uneven by Custom
  breaks, count from the first tick. The layout reserves room for the
  labelled ticks only, and wrapped x labels share the width among them.
  Not offered on categorical or histogram axes (their "Tick every" /
  "Label every" thins ticks and labels together) or on the radar R axis
  (its rings already count apart from its labels, under Gridlines).
- **Angle** (Tick labels) — tick label rotation in degrees. Blank =
  auto: a categorical / ordinal x-axis rotates its labels to -45° when
  two NEIGHBORING labels would collide (half of each label's measured
  width plus a quarter-em gap exceeds the spacing between their ticks;
  `lib/autoLabelAngle.ts`), every other axis stays level. One wide label
  beside short ones therefore fits where it wouldn't beside another
  wide one — the test is per neighbor pair, not widest-label-vs-band.
  The renderer publishes the angle it resolved and the blank field
  shows it as its placeholder (so the spinner steps from -45, not 0).
  Any typed number is explicit and wins outright, INCLUDING 0: a
  **set to 0** link appears beside the field while auto has rotated
  the labels, and pins them level; **reset** on an explicit value
  returns the field to auto. Stored 0 meant auto before visuals v6 —
  that migration (and the seed / bundle-import paths, which carry no
  storage version) clears it to blank. The tick density control
  (**Count** / **Tick every** / **Label every**) lives in the **Ticks**
  section on every axis, the radar r axis included — r's Ticks section
  holds only that control, since the radar draws no r tick marks; r
  has no Scale section (no r ranges or breaks).
- **Color rules** (Tick labels) — a right-aligned **"+ Add color
  rule"** link directly under the tick-label font editor's Color row
  (x and y panels only; the radar r panel has none — its r ticks carry
  no value to test). Each rule is a condition box plus a color, the
  §4.1 "Color rules" grammar: `>`, `<`, `>=`, `<=` compare numbers;
  `==` and `!=` also match text. A rule compares against each tick
  label's OWN value — the category name on a categorical axis (`==
  West`), the tick number on a quantitative one (`>= 80`; a mirrored
  axis compares the magnitude the label shows) — and the first match
  recolors just that label; every other label keeps the Color row's
  color (or the inherited Text color). A tick has no dataset rows, so
  the only `{Variable}` a rule can test here is a FACET variable: each
  panel's axis evaluates its rules against that panel's facet values
  as a one-row record (`facetPanelRow` — `{ Company: "Merck" }` in wrap
  mode, the row and column variables in grid mode), so `== Cardiology
  AND {Company} == Merck` recolors the Cardiology label in the Merck
  panel alone, while any other `{Variable}` never fires. The help line
  therefore omits the general `{Variable}` tip and gives that facet
  example instead. Stored
  sparsely as `AxisConfig.tickLabelColorRules`; removing the last rule
  clears the field, so the Tick labels dot and the encoding row's dot
  only light while a rule exists. Renaming a variable rewrites any
  `{token}` in the conditions like every other rule list. Facet panels
  that draw the axis apply the same rules.
- **Wrap text** (Tick labels) — line-wraps long tick labels. X-axis
  labels wrap to their per-tick slot width; y-axis and radar r-axis
  labels wrap to a fixed font-relative max width (~8em). Wrapping
  breaks on spaces, splitting a word only when it alone exceeds a
  line. While on, the categorical auto-rotate stays off (wrapping
  replaces rotation as the overflow strategy); an explicit tick label
  angle still applies. The layout solver reserves matching multi-line
  room (line count below the x-axis, widest line left of the y-axis).
- **Characters** (Tick labels) — shown while Wrap text is on. Blank
  ("Auto") keeps the width-based wrap above. A number sets a target
  line length instead: each line breaks at the space or internal
  hyphen NEAREST that many characters (same rule as Data Labels'
  Wrap text → Characters), explicit line breaks are honored, and a
  single word longer than the target stays whole rather than being
  split. Applies to x, y and radar r axes; the solver pre-wraps with
  the same target so reserved room matches.
- **Align** (Tick labels, right after Angle) — a left / center / right
  row (same glyph buttons as the Labels panel), always shown on x, y
  and the radar r axis. Wrapped labels align their lines within the
  wrapped block; the block itself stays anchored to its tick. Unwrapped
  (single-line) labels align within the axis's shared label column:
  y-axis labels align to a common edge of the column (as wide as the
  axis's widest label), radar r labels likewise right of the spoke,
  and x-axis labels — which have no column — anchor at their own tick
  (left starts the label at the tick, the time-axis style). The
  default is the axis's natural alignment — centered under an x tick,
  right-aligned against a left y axis (left-aligned against a
  right-side one, see Side), left-aligned at the radar spoke. Rotated
  x labels flip that default with their anchor: negative angles
  naturally right-align, positive left-align (the reverse on a top x
  axis). Picking the natural value stores nothing, so the "changed"
  dot lights only for a real deviation. The stored field keeps its
  historical `wrapTickLabelAlign` name.
- **Tick label format** — the **Label format** row: a dropdown of preset d3-format strings,
  grouped **Numeric** (comma-separated thousands, whole numbers,
  percent), **Currency** (whole dollars, dollars and cents, and
  Thousands / Millions / Billions — `$,.1~fK`, `…M`, `…B`),
  **Scientific** (scientific notation, SI prefix, and plain-number
  Millions / Billions — `,.1~fM`, `,.1~fB`) and **Temporal**, plus a
  Literal "as-is" option, that populates
  an editable text box. The user can pick a preset and then refine it
  as raw d3-format syntax. The Temporal group's **Year Mixed** preset
  (`year-ends`) is the house style for year-only axes: the first and
  last tick spell the year in full and the ticks between abbreviate it
  with a typographic apostrophe — 2020 ’22 ’24 ’26 ’28 2030. It reads a
  year as a Date, a plain number (never coerced through a date, unlike
  `%Y`, which turns a bare 2020 into 1970) or a numeric category; the
  ends are the ends of the tick set as drawn — Custom breaks, facet
  replaced ticks and a categorical stride included — and one or two
  ticks print in full. Legend gradient breaks get the same ends
  treatment; everywhere else (data labels, tooltips) there are no ends
  and every year prints in full. A d3 spec ending in an uppercase `K`, `M` or
  `B` divides every value by that scale and prints the letter after it
  ("$12.5K", "$1.2M", "$1.2B"): ONE scale for every label, unlike the
  SI-prefix preset, which d3 picks per value (and spells billions "G").
  The letter works on any numeric spec (`,.0fM` → "7M"). The dropdown keeps
  SHOWING the preset the box's text came from, so the pair reads as
  "the preset I picked" over "my edit of it": an exact match wins,
  otherwise the spec is split off the literal text around it (`,.0f kg`
  → Whole numbers, `€literal` → Literal) and matched, and an empty box
  reads as Auto. Box text no preset accounts for — a hand-written spec,
  or a preset this chart doesn't offer — shows a display-only **Custom
  (edited below)** entry; picking it changes nothing. Every format
  dropdown in the sidebar — x / y / r tick labels, the chord ring
  axis's Tick labels, radar Spoke labels, per-field data labels, legend
  measure labels — offers this ONE preset list (`formatPresetGroups`,
  rendered by `FormatPresetOptions`); only the countries-level
  Geography group (§ maps) is conditional.
  The box also takes literal text around the value (a help line under
  it says so — "Text around the value goes in the same box: `,.0f kg`,
  `literal%`, `€literal`." — and the box's hover tooltip spells it out), so whole-number
  percents (3 meaning 3%) need no derived variable: `literal%` prints
  "3%" (also a preset, "Literal + %"), `literal units` prints "3 units",
  `€literal` prints "€3", and text after a d3 code is appended too
  (`,.0f kg` → "1,234 kg"; a d3 code never contains whitespace, so the
  split is at the first space). The text is kept verbatim — the space
  in `literal units` is the gap, `literal%` has none. Time-format codes
  are used whole (`%Y years` already prints its text). A DATE axis's
  Auto labels share ONE format, chosen from the finest calendar
  component across its ticks: year starts read "1949 … 2019", a set
  with a month start among them reads "Jan 1988 … Oct 1988", day starts
  "Mar 5, 2024", then "… 09:00", "… 09:00:15" (never d3's per-tick mix
  of "1988", "Jul" and "04 PM"). Literal on a date axis means the value
  straight from the data column: the column's text SHAPE is read from
  its cells and every tick prints in it — a column of "1947", "1948" …
  labels ticks "1949", "1959" (never "1949-01"), a column of "7/15/1988"
  labels them M/D/YYYY. A tick landing
  exactly on a cell prints that cell; only a column whose cells don't
  share a recognised shape falls back to ISO text at the tick set's
  granularity ("1988", "1988-07", "2024-03-05"). A lone date elsewhere
  (a data label) prints ISO at its own granularity. The explicit
  form `prefix{spec}suffix` covers the rest: `{}%` wraps the Auto
  labels ("0%", "5%", "10%"), `~{,.0f}` puts text before a d3 code. An
  empty value stays empty (never a bare "%"). Everything is the ONE
  stored string the user typed (`parseFormatSpec`), so saved visuals,
  themes, undo, and the "changed" dot need no new fields; the dollar /
  percent cell hints (§ 2.2) fill the *spec* half when it is Auto and
  keep the text.
- **Jitter** (the categorical side of a strip plot) — spreads each
  category's points sideways within the band by a fraction of the band
  width; 0 (the default) stacks them on the band center. The offset is
  a stable hash of the row index, so points never dance between
  renders. **Only jitter overlapping points** (shown once Jitter is
  above 0, since it does nothing at 0) keeps every point that sits
  alone on the band center and jitters only the points that share an
  exact position — same category AND same value — with at least one
  other point. Near-but-distinct values are not "overlapping" and stay
  put. A stack splits evenly between the two sides of the band center
  (two points go one each way; three go two and one, which side gets
  the extra being a stable per-stack coin flip), and within a side the
  points take evenly spaced distances out to the jitter width, each
  nudged by a stable per-row amount, so stacked points never move
  together or land on each other. The "Mark mean" point is never
  jittered.
- **Distribution overlay** — adds a violin or box plot on the value
  axis of strip plots (categorical × quantitative). The box draws its
  Tukey outliers as small open circles only while the underlying data
  points are hidden; when "Show points" is on the real points already
  mark those values, so the box suppresses its own outlier circles
  rather than double-drawing them. **Size → Violin / box outline**
  (listed only while the overlay draws) drives the violin outline and
  all box strokes (body, whiskers, caps, outlier circles) — a separate
  thickness from the points' own outline; 0 hides the borders. The median line stays 1.5× that width for
  emphasis. The body's fill pattern is the Pattern menu's **Violin /
  box fill** pick (see the Pattern menu), separate from the points'.
  **Mark mean** (box only; offered only while "Show points"
  is off, since among visible points the mean would be lost) draws one
  point per box at the category's arithmetic mean. That point IS a
  scatter mark, built through the same pipeline as the hidden data
  points: glyph from the Shape panel, outline thickness from the Size
  panel, fill and outline colors from the Color panel (per category when hue is
  mapped to the category field), opacity from the Opacity panel and
  size from the Size panel's point size. It sits on the box's center
  line (never jittered), draws over the box and fades with its
  category on legend hover.
  **Every part hovers on its own.** On a violin / box chart the box,
  the violin, each data point, each mean point and each outlier ring
  is a separate hover target with its own tooltip (see §10), and a
  direct hover lights THAT element alone: it takes the Hover options'
  recolor / outline, and everything else — the other parts of its own
  category included — fades. The box sits inside the violin, so the
  pointer over the box reads the box and the band around it reads the
  violin; a point or mean drawn over a shape wins over the shape. In a
  faceted chart the twin element in another panel recedes with the
  rest. This holds with or without a Color variable (the category is
  what the parts are keyed on). A LEGEND hover still highlights by
  category: on the category variable it fades the other categories'
  shapes, means and points; on any other variable the shapes stay
  untouched (a shape spans its values).
- **Regression** (X position only) — offered when BOTH position axes
  are quantitative (the exact complement of the violin/box situation;
  the two sections never co-occur). "Add regression line" fits y-on-x
  by least squares — **Linear** or **Polynomial** with a degree of
  2–6 — and draws the fitted curve over the dots, clipped to the plot
  area and never extrapolated past the data's x-extent. **Position**
  picks whether the line draws in front of or behind the dots (front
  by default). **Line per group** fits one line per value of an
  explicit grouping variable (pre-filled with the hue field when one
  is mapped, otherwise blank; the pooled line draws until a variable
  is chosen) — when the grouping variable IS the hue field, each
  group's line inherits its hue color. **Confidence interval** adds a
  pointwise CI band for the mean response at a configurable level
  (default 95%); the band needs residual degrees of freedom, so a
  saturated fit draws the line only. Fits are per facet panel. Line
  and band styling live in the Color and Opacity menus under
  **Regression line** / **Confidence interval** subheaders — the
  Color panel's Regression line subheader also carries the line's
  width. The line's dash lives in the **Pattern** menu's Regression
  line subheader, with the same options per-category lines get (None /
  dashed / dotted / dash-dot / a custom dasharray string); per-group
  fits share the one dash choice. That subheader also carries "Apply
  pattern to range" (From/To x-values): the dash draws only within the
  window, solid outside — for marking the extrapolation/forecast
  region of the fit. Theme defaults: `regressionStroke`,
  `regressionCiFill`.
- **Reset to defaults** — pulls from the theme's per-axis gridline
  defaults.

### 5.2 Position scales
Built per-axis from the data: linear for quantitative, time for
temporal, point scale for categorical and string-ordinal, linear over
numbers for numeric-ordinal. Date cells read on the LOCAL clock
(`lib/localDate.ts`: a bare year, year-month or ISO date is local
midnight — the clock the time scale, its `nice()`, the ticks and the
Scale-range pins all use), never as UTC midnight, which in the Americas
is the evening before: that floored a yearly axis a whole empty year
early on the left while its last point touched the right edge. Across facets, panels with shared axes
are aligned by their **axis spines** (the inner plot edges), so axis
labels and gridlines line up regardless of panel pixel width.

**Intervals widen the measure axis.** The measure axis's domain covers
every interval's ends as well as the measure values
(`intervalExtent`, a plain loop over the rows), so no error bar or band
is clipped; shared facet axes pool them the same way, and the layout
solver sizes the tick labels from the same extent. An interval measure
axis with NO variable (`x + interval`) is a linear scale over the
intervals' extent alone, read as quantitative everywhere an axis's
type matters — so Min / Max, Custom breaks and the facet range editors
apply to it (`axisRangeIsContinuous` with the channel configs), and its
title, untyped, is the pairs' variables, comma-joined ("rate_low,
rate_high"; `intervalAxisTitle` — display only, never stored). Its
$ / % cell hint comes from the first interval variable. Value-mode
annotations and data labels on such an axis are not supported in v1.

---

## 6. Layout & rendering

### 6.1 Unified renderer
A single SVG, single solver. The solver (`facetLayoutSolver.ts`) is a
pure function that takes the container size + encoding metadata and
emits rectangles for every visual element: each panel's outer cell,
each panel's plot inner, the shared title/subtitle/x-title/y-title
positions, optional scroll dimensions. The renderer (`PlotCanvas.tsx`)
consumes this spec, draws shared chrome, then iterates panels and
delegates each panel's marks to a per-mode renderer.

**Layout priority**: the inner plot rect is the primary alignment
target; padding around it adjusts to the actual rendered tick-label
and title sizes per axis. If one panel needs more space because of
longer tick labels, ALL panels in its row / column get the same outer
padding so the inner rects stay aligned.

### 6.2 Per-mode renderers
- **BarPlot** — vertical (`bars-x`) or horizontal (`bars-y`) bars
  aggregated by category. Stack / group / overlay behavior is
  **per-channel**: every mapped color-like channel (hue, pattern,
  brightness, opacity, saturation) carries its own `stackMode`, and
  the `layoutSlices` engine composes them — `group`-mode channels
  partition the category axis into nested sub-bands (precedence
  **hue > pattern > brightness > opacity > saturation** orders
  outer→inner), while `stack`/`overlay`-mode channels partition the
  measure axis within each leaf sub-band. "Grouped by color, stacked
  by pattern" is hue=group + pattern=stack. `computeBarMeasureMax` /
  `computeBarMeasureMin` are leaf-aware so the axis bounds match the
  bars. Data labels show per-bar values.
  **Negative measures point the bar the other way.** The measure axis
  auto-fits to `[min(0, lowest), max(1, highest)]`, so a negative value
  draws from the zero baseline away from the positive direction (down
  on `bars-x`, left on `bars-y`) instead of collapsing to nothing. Bars
  stack DIVERGING: within a leaf, positives cumulate up from zero and
  negatives down from zero on separate ledgers, so neither side eats
  into the other. An all-positive chart is unchanged (floor stays 0);
  an all-negative chart tops out at 0 rather than stranding empty axis
  above every bar. Faceted panels sharing a measure axis share the
  floor too, so a panel with no negative values still sits on the
  group's baseline. Areas keep the zero floor for now — the behavior is
  gated on the `canvas.supportsNegativeMeasure` mode trait, which only
  the bar modes declare. **Use a mirrored axis** (§5.1) rides on this
  same geometry: it sign-flips one direction level's positive measures
  before aggregation, so the bars split around 0 with nothing negative
  in the data; the `Aggregation.mirrored` flag turns every displayed
  value back into a magnitude.
  **Combo marks layer** (`combo-x` / `combo-y`, §3.3): BarPlot also
  renders the other position variable as scatter marks over the bars —
  ScatterPlot's own `buildMarks` / `renderConnectionLines` /
  `renderAxisStems` / `renderMarkPaths` run over the bars' scales (a
  point scale over the band centers for the category axis, the measure
  scale for the values), with Length and Angle stripped from the
  aesthetics the marks resolve so Length means the bars, not a segment
  on each point. Marks are per ROW, not aggregated; lines sort along
  the category axis like a line chart. The layer has its own hover
  state (full-row tooltip, "Show tooltips only at points", point
  sampling, draw order) and its pattern defs merge with the bars' by
  svgId. The measure bounds include the marks' extent
  (`lib/comboOverlay.ts`, shared with the shared-axis fold and the
  solver's tick estimate). The marks' fills are rewritten after
  `buildMarks` through `comboPointFillResolver` (same module): the
  Point fill slot when configured, else the row's line color via the
  shared `resolveConnectionStroke` chain keyed by its Connection
  value — the per-shape fill / stroke follow when they were derived
  from the hue fill; pattern fills and explicit per-category shape
  overrides stay. Data labels draw in two `DataLabelsLayer` instances
  split by `labelFilter`: the bars' from slice anchors, the marks'
  from the row path over the marks' scales (ranked per Connection
  series like a line chart's), each label routed by `dataLabelLayerFor`
  (`fieldLayers`, else the variables it shows against
  `comboMarksFields`). The layout reserve routes the same way, so a
  label on the marks takes no bar-side shift.
- **ScatterPlot** — points at (x, y), sized by area, colored by hue,
  shaped by shape. When `connection` is mapped, renders polyline
  overlays (line chart). The Connection panel's "Show points" control
  is the place where point sampling lives — it's a Connection
  feature, not a scatter-wide one.
  **Interval layer** (§3.3, §4.4b): drawn from the one resolved plan
  (`useIntervalPlan` → `resolveIntervalPlan`, the same the panel and
  menus read) after the distribution overlays and before the stems,
  lines and points. Each interval sits at its row's category position,
  never jittered; a body's width is the category step × 0.36 × the
  measure axis's box width scale (the step is the point scale's, or on
  a continuous category axis the smallest gap between two marks,
  `intervalSlotStep`, measured over the axis's own rows — pooled under
  a shared facet axis — so every panel draws the same width), and a
  horizontal chart swaps the coordinates. On a continuous (number or
  date) category axis, the kinds with a width (error bars' caps, box,
  bars, ticks) pull the axis's range in by half a mark at each end
  (`insetIntervalCategoryScale`), so the first and last marks stay on
  the plot instead of covering the other axis's tick labels or
  crossing into the next facet panel; a band has no width and spans
  the full range.
  Every kind is painted by one styler (`intervalStyler`), per row: the
  Interval fill's color slot, shaded by its Saturation / Brightness, at
  its opacity (a band's untouched 0.3, `intervalFillDefaultOpacity`),
  patterned by its own picks (`resolveIntervalPatternDef`), and the
  Interval line's color slot, shaded and at its opacity, at its row's
  thickness (`intervalLineWidthResolver`) in its row's dash
  (`intervalLineDashResolver`; caps and open / close ticks solid). Untouched, the render configs
  carry both slots' Color-following default (`withColorSlotDefaults`).
  Bands are one polygon per Connection series in category order, in the
  Interval fill read off the series' first row; the Connection line over
  them is sorted the same way — by y, not x, where the categories run
  down Y (`lineOrderAxis`, passed to `renderConnectionLines` and the
  "Show points" sampling); error bars, a segment's line and ticks are
  Interval line strokes (thick error bars × 2.5), round-capped; bars
  are Interval fill bodies outlined in the Interval line; boxes the
  same per row, with the measure value as the median line (1.5 × the
  line). A segment's two ends are the points. With the measure axis
  empty (`x + interval`) the axis is built from the intervals'
  extent, and points — which need both positions — draw none, so the
  intervals are the whole chart. Every interval mark is a hover target
  showing its row (§10), and a box hides the points.
- **AreaPlot** — stacked or overlaid filled regions. Line vs area
  fill toggle controls outline-only vs filled rendering, and exposes
  independent line and area colors. The Color menu's Line subheader
  (areas and filled radars) offers "Auto" (each layer's outline
  inherits its fill), "Single color" (one uniform stroke via
  `connection.strokeColor`), or a theme palette; per-value overrides
  win on top in every mode.
- **PiePlot** — single centered pie or grid of pies along x / y.
- **TilePlot** — heatmap grid with hue per (x, y) cell. Cells tile
  FLUSH (zero band padding); like the treemap mosaic, separation comes
  solely from the outline stroke, which follows the universal mark
  outline (Size → Cell outline for its thickness; color, opacity and
  shading through `lib/markOutline`) — 0 gives an entirely gapless grid. A cell
  is a body: its fill runs through `resolveLayerColor` like a bar's, so
  it takes Opacity, Saturation, Brightness and Pattern (§4). Mapping a
  variable to Opacity keeps the chart a heatmap and varies the cells; it
  used to turn the grid into points.
- **HexbinPlot** — quantitative x × y binned onto a hex lattice in
  data space (`lib/hexbins.ts`, shared with the legend), one hexagon
  path per occupied cell, filled through the quantitative hue
  gradient over `[0, maxCount]`. Axis scales are built exactly like
  ScatterPlot's quantitative branch (same domain math the binning
  replicates), so cells align with gridlines; hexagons are the
  affine image of the normalized lattice (they stretch to the plot's
  aspect ratio but still tile). See §3.3 for the mode trigger. Each cell
  keeps the rows that fell in it (`HexbinCell.rows`), so beside its
  count-driven Color it takes Opacity, Saturation, Brightness, Pattern
  and the shared outline like a heatmap cell (§4).
- **RadarPlot** — polar chart: `r` (radial distance) + `angle`
  (spokes), points joined into closed polygons per connection series.
  Filled polygons take the Pattern menu's separate "Polygon fill" pick
  (`resolvePolygonPatternDef`); points take the ordinary point-fill
  pattern (§4.2). Each series paints as ONE unit — polygon body +
  outline, then its own dots — in draw order, so a series underneath
  never has its points poke through the series above it; points with
  no connection value paint last. The polygon's outline is the chart's
  **Line**, and it dashes like a line chart's (Pattern → Line): a default
  or custom dash, a dash per category of a Pattern variable (read off the
  series' first row, as its color is), "Fill dash gaps" (a gap-colored
  underlay beneath the dashes) and "Apply pattern to range". The range
  runs AROUND the angle axis: From / To name spokes, the edges between
  two spokes inside the window dash and the rest of the loop stays solid
  (`lib/dashLoopRange.ts`); "Blank" leaves a gap there instead. A solid
  outline is still the one `<polygon>` per series.
- **GeoChoroplethPlot / GeoSymbolPlot / GeoPointPlot** — the three
  geographic modes (region fill, centroid bubbles, lon/lat dots).
  All draw over a shared **GeoBasemap** (d3-geo projection + region
  outlines) and are gated on MapConfig (§3.3).
- **PackedCirclesPlot / TreemapPlot / SunburstPlot** — the three
  hierarchy layouts, all thin wrappers over `useHierarchyScaffold`
  (tree building from `lib/buildHierarchy.ts`, derived channel
  sources, the per-node fill chain — hue → sat/bri → opacity — the
  scatter outline chain via `resolveShapeColors`, hover tooltips, and
  the axis-less cartesian coord). Each renderer owns only its d3
  layout call and mark emission: `pack` → circles (container labels
  on the top rim, leaves centered), `treemap` → rects (LEAF labels
  only, centered — no container header strips by design; grouping
  reads through color), `partition` → arcs (labels on the arc's
  mid-angle when the arc can hold them, emitted through the shared
  `DataLabelsLayer` in its `"layout"` gate so the Data Labels
  fine-tuning applies — see §6.5; sunburst draws its own polar
  geometry like the pie renderer, so canvas traits stay cartesian).
  Labels render only when they fit, and are STYLED by the Data Labels
  section (§6.5): the **Value** field picks each leaf's text (default:
  the node's name from the ID column — so flat / anonymous-grouped
  variants have unlabeled leaves until a Value field is mapped, which
  is also how those leaves GAIN labels), formatted through the decimals
  option; **Color** applies the full label color stack (single color,
  palette-by-hue-field with per-value overrides, gradients, conditional
  rules); **Size** scales each leaf's font across [sizeMin, sizeMax]
  (fit checks use each label's own size), plus font family / weight /
  italic / underline. Containers always show their NAME — a container
  aggregates many rows, so a value field doesn't apply — but take the
  same color/size styling (resolved against their row when row-backed,
  else the single fallback color). Color and Size also offer the
  hierarchy-DERIVED sources (the label analogue of the mark channels'
  derived variables, offered only in tree modes with a mapped
  connection): Color takes **"Top-level group"** (categorical — every
  label colored by its outermost ancestor, implicit containers
  included) or **"Nesting depth"** (ordinal — per-level colors, with
  the same per-value override swatches as a field); Size takes
  **"Nesting depth"** with the TOP level at Max and the deepest level
  at Min — big group titles, small leaf labels; swapping Min/Max
  inverts (deliberately opposite the sat/bri "outermost = Min"
  convention, and noted in the Size panel).
  EVERY mark's border — leaf, row-backed container, implicit
  container — resolves through the one outline chain (`outlineHue`
  when the node has a row, else the one outline color, always at the
  outline thickness set under Size; 0 hides borders). No hidden
  container rim. Without derived colors, packed-circle / sunburst
  containers keep the light wash fill (not yet themeable). The
  TREEMAP is a FLUSH leaf mosaic: zero padding, no container marks
  at all (with no gutters they'd be fully covered anyway) — tile
  separation comes solely from the outline stroke, so outline width
  0 gives an entirely borderless mosaic, and grouping reads through
  leaf colors. Faceting lays out each panel independently.
- **ChordPlot / SankeyPlot** — the two flow layouts, thin wrappers
  over `useFlowScaffold` (graph building from `lib/buildFlowGraph.ts`,
  the union-domain node color scale, edge styling, hover tooltips,
  the axis-less cartesian coord). `chord` (d3-chord `chordDirected`,
  so the two directions of a node pair stay distinct ribbons) → a
  node-arc ring with directed ribbons, self-loops included, node
  labels outside the ring when they fit; `sankey` (d3-sankey) →
  node rects in flow columns joined by links in their source node's
  color at the Ribbons opacity slot (default 0.45 — the translucent
  wash; node rects draw at the Nodes slot, default 1), labels beside
  nodes (flipping to the inside at the last column), cycle-broken
  with the in-plot notice (§3.3).
  Both own their geometry like sunburst does, so canvas traits stay
  cartesian.

### 6.3 Aggregation
Bars, areas, pies, and tile aggregate values per category. If
multiple rows share the same category (or x+hue combination for
stacked charts), their values are summed for the rendered mark.
Scatter and scatter+connection do NOT aggregate — they render one
mark per row.

### 6.4 Title positioning
A single `TITLE_LABEL_GAP_PX` constant (currently 25) controls the
default distance between any axis title and its tick labels.

**Y-offset sign convention (all offset inputs):** every sidebar input
that nudges something vertically — title/facet/legend-title offsets,
data-label X/Y offsets (including first/last endpoint overrides), the
caption Y offset — reads positive = up, negative = down (math
convention, friendlier for non-web users). Stored config values remain
in screen coordinates (positive = down); the sign flips only at the
input boundary, so saved charts are unaffected. This includes the
axis "Adjust position" Y input. The one exception that keeps its own
semantics is the inside-legend X/Y (fractional coordinates, not a
nudge).

**Every X / Y position input carries its own reset link** (title,
facet-title and panel-title Adjust position, data-label X / Y at every
scope plus the pie / sunburst Angle and R, caption Adjust position, the
inside-legend X / Y), shown only while that one value differs from its
default (0 for the nudges; the config default elsewhere). There is no
shared reset on an "Adjust position" header. The same per-input rule
covers the caption's Size Width / Height (reset = auto) and the data
labels' wrap Characters (reset = 20).

User-set per-title offsets (`xAxisTitle`, `yAxisTitle`, `title`,
`subtitle`) shift the title in pixels with **asymmetric** auto-grow
behavior:

- **Moving the title TOWARD the plot**: no plot adjustment. The title
  moves into existing margin space, eventually overlapping axes or the
  plot itself — fine, the user can intentionally place the y-title to
  the right of the axis if they want.
- **Moving the title AWAY from the plot**: the canvas adjusts so the
  title stays in view. The plot shrinks to give the title room rather
  than letting it clip the canvas edge.

Titles respect alignment toggles (left / center / right) and the
y-title can be set to render horizontally instead of rotated -90°.

### 6.5 Data labels
Data labels are a separate layer drawn on top of the chart marks.
They respect alignment toggles (left / center / right glyph
buttons — and on a pie or sunburst a fourth, **Outward**, drawn as a
right-aligned and a left-aligned block back to back: each label hangs
away from the figure's center, so one on the right side starts at its
anchor, one on the left ends there, and one within 10° of straight up
or down is centered; it works per label, per variable and per series
end like the other three, and reads as centered on any chart that has
no center to hang from), offer position adjusters in px (apply to the whole label
group along x or y), and an **Angle** input (±90°, same convention as
the axes' tick-label Angle: positive = clockwise) that rotates each
label — together with its text-background rect — around its own anchor
point. Rotation is paint-time only: the overlap-avoidance pass and the
solver's margin reserve still measure the unrotated footprint, and it
is layer-wide (no first/last split).

The position rows (**X / Y**, or **Angle** alone on a pie — there is no R
row; pie labels sit at the wedge midpoint and the Adjust-position R%
nudge moves them radially) start on the
chart's own encodings: an unset row INHERITS the chart's field for that
channel, live (re-map the chart's X and the labels follow), and the
dropdown shows it selected. Picking a field overrides it; picking
**— none —** is stored as `none: true` (an unset row would inherit
again). The inherited value is resolved at read time
(`resolveDataLabelPositions`, renderers via
`renderDataLabelsEncodingsAtom`) and never written into the visual.
Labels still draw only once a **Value** is mapped, so nothing appears
until the user picks one.

On a bar chart (Length with X for vertical bars, Length with Y for
horizontal ones; not a chart with fields on both X and Y besides
Length, such as a combo or a vector field), the value axis has no
chart field to inherit, so the moment labels get a Value (a Value
pick, a first checked variable, or a settings patch setting one) the
unset value-axis row (Y on vertical bars, X on horizontal) is set to
the Length variable and stored, and the labels draw on their bars at
once, stacked or grouped bars included
(`withBarLabelPosition`, `lib/dataLabelsPosition.ts`). A row already
set, to another field or to **— none —**, stays. A chart spec that
turns labels on this way gets a note naming the position and
`dataLabelsConfig.barLabelPosition`, the setting that moves them along
the bar.

On a point or line chart whose intervals draw (§3.2, §3.3 "Intervals"),
an interval label is an ordinary data label: every control below applies
to it as it does to a point label, and only where it sits differs
(`lib/intervalLabels.ts`). A label that shows a PLOTTED interval value —
a drawn pair's From or To variable (not a Box's or the Ticks' undrawn
third), or one of the ± variable's two bounds — sits at that value on the
measure axis, row by row, at the row's category; a label showing several
of them is placed against the span from the lowest to the highest value
it shows. A label shows the value of the variable it was asked to show,
like every label: one at an end draws in every row where THAT end has a
value, whether or not the row's interval draws. A row whose interval is
skipped (one end blank: no mark draws there) still gets the label for
the end that has a value, at that value; the label for the blank end
draws nothing, and a composed label naming it prints the blank token
empty, as any composed label does (`{lo}–{hi}` reads "4.3–"). With no
mark to place against, the Placement pair places the label as against a
mark of no extent at its value: Outside / Inside the end hang it the
4 px pad from the value itself (not from a cap or a dot), on the side that
end takes when its two ends are level — From below (left), To above
(right) — and beside the mark puts it the pad from the category's
center. A label showing several ends sits on the span of the values
present, placed against the marks of the intervals the row does draw.
A ± bound is computed from the measure and the ± variable, so it has a
value exactly when its interval draws. A label that shows the measure
(alone, or among other variables: `{rate} ({lo}–{hi})`), or nothing the
Interval row names, stays on the point as it does today. A label that
shows only variables of intervals that draw NOTHING — a pair with a side
missing or no longer quantitative, a Box's or the Ticks' third — draws
nowhere: it never falls onto the point (a box's median) in their place.
The measure-axis row (Y on a vertical chart, X on a
horizontal one) reads **Its own value** while untouched — unset, or
naming the chart's measure, inherited or stored by a settings patch —
and stores nothing (picking it clears the row); the chart's measure is
not listed there, since a label showing it sits at it either way. Naming
any OTHER variable there moves every label to it, as on any chart, and
**— none —** hides every label, as on any chart. With nothing on the
measure axis (`x + interval`) labels need only the category row: a
label at an interval value draws (such charts used to draw no labels at
all), and one showing nothing plotted — a city name — has no position
and draws nothing, exactly as an ordinary label with no Y. The panel
says so in one line under the measure row ("Labels sit at the interval
values they show. One that shows none of them draws only once Y position
names a variable.") until the row names a variable, which positions every
label as today. The single ± variable's two bounds have no column, so
they are offered under Value and in the "Multiple variables…" checklist
the way Bar total is, NAMED FROM THE DATA: "<measure> low" and
"<measure> high" (`score low`, `score high`) — the same names the tooltip
rows use (§10). The name is the dropdown entry, the `{score low}` token
and the key in every per-label map; a data set column of that exact name
wins and the computed bound isn't offered; a rename of the measure (or a
template rebind) renames them wherever they are stored (values, composed
labels, per-label maps). They print in the measure's label format unless
given their own (a read-time fold, like the dollar / percent hints: the
Label format box still reads Auto), each rounded first to the decimal
places its two inputs carry (the more of the two), so the Auto format
prints 4.3, not the sum's float noise 4.300000000000001 (as the tooltip,
§10). Labels on the intervals take the
bars' **Placement** pair (below), worded for marks. A label at one
Segment end fades with that end when an "Interval ends" legend entry is
hovered, as the end's glyph does; labels take no "Interval ends" color
of their own — their color is the Data Labels Color controls', as for
every label.

The layer also has these controls:

In the TREE layouts (packed circles / treemap / sunburst) labels are
placed by the layout itself, so the panel hides its position rows.
Value, Color, Size, and Text still apply
(see §6.2); Value defaults to each row's name. Packed circles and
treemap draw their labels themselves, so the position / overlap /
background fine-tuning stands down there too. The SUNBURST hands its
arc anchors (already placed, styled, and fit-gated) to this layer in a
`"layout"` gate — no position or Value mapping required, and the
per-series "Which labels" selection stands down (no series) — so it
keeps the rest of the fine-tuning like a pie: Avoid overlaps (the 2-D
spread, as on maps), Align (Outward included — each arc label hangs
away from the center), text Angle, Wrap text (the fit gate
then measures the widest wrapped line, so wrapping is how a long name
fits a narrow arc), X/Y pixel nudges, position rules, and Text
Background. Its **Adjust position** polar pair is Angle (the pie's
`polarLabelAngle`, rotating every label off its arc's midpoint) and a
RING-relative **R** (`ringLabelRadius`, percent across the ring's
thickness from the inner edge — 50% (default) is the middle, 100% the
outer edge, >100% outside the ring); the pie's center-relative R
doesn't transfer because each ring sits at its own radius.

On the FLOW diagrams (chord / sankey) labels sit on NODES — beside each
sankey rect (left of last-column nodes, right of the rest, vertically
centered) and just outside the chord ring (outside the ring axis when
shown) at the node's mid-angle. The renderers hand those anchors to this
layer in the `"layout"` gate, like the sunburst, so labels show with
nothing mapped. The **X / Y position rows are greyed out, not hidden**
(a note says labels sit beside each node); everything else applies:

- **Value** starts on the SOURCE column — the node names — shown
  selected (an unset Value means that column on a flow), so its Text
  format, before / after text included, is right there. Picking
  **— none —** hides the node labels (stored as `value.none`, since an
  unset Value already means "the names"); "Multiple variables…" from an
  empty checklist starts with the source column checked. It offers the data set's
  variables plus three flow-only values — **Flow in**, **Flow out**, and
  **Node total** (the drawn size: in + out on a chord, whose arc spans
  both its outgoing and incoming ribbons; the larger of the two on a
  sankey) — and
  "Multiple variables…" composes them like any chart (`{Start} · in
  {Flow in}`; the source and target columns both read as the node's
  name). A dataset variable on a node aggregates the node's OUTGOING rows
  (an end node with none uses its incoming rows) — numbers sum, text
  takes the first non-empty value, the bar-label rule — so a middle node
  isn't counted twice. A column already named like a flow-only value
  keeps the name (the flow-only value isn't offered). The TARGET column
  and the WEIGHT column aren't listed under Value / Size — on a node the
  first repeats the name (the source column already offers it) and the
  second is Flow out again (Flow in on an end node) — unless already
  picked. Totals follow the
  DRAWN edges: on a sankey, the cycle-closing edges it hides don't count.
  `lib/flowNodeLabels.ts` builds each node's record.
- **Color** maps the data set's variables; on an endpoint column it
  colors labels by node over the same node-union domain as the marks.
  **Size** also accepts the flow-only values (font scales with node
  total).
- **Which labels** (under Label selection) picks NODES by flow
  direction — one choice for every label (`flowLabelNodes`). Sankey: All
  nodes (default) · First senders (no incoming flow) · All senders (any
  outgoing) · Last receivers (no outgoing flow) · All receivers (any
  incoming). Chord: All nodes · Senders · Receivers; a sankey-only pick
  reads as its chord equivalent, and when every node both sends and
  receives a hint says the three label the same nodes. The per-series
  "Which labels" / "Of each" stand down (no series).
- **Position and alignment**, **Text** and **Box** all
  apply. Align's default (center) is automatic:
  text reads away from the node (end-anchored on the left half of the
  ring and on a sankey's last column); Left / Right force the anchor.
  The chord ring makes room for its labels: each selected node's widest
  line (composed labels included, at the largest size a mapped Size can
  reach, cut at the Wrap width when wrapping) is measured first, and the
  ring takes the largest radius at which every label fits inside the
  panel at its own angle. It never shrinks below half its room — past
  that, very long names run over the edge rather than disappear.

Defaults come from the theme's **Data labels** text block (Settings →
Themes → Text: family, color, size, weight, italic, underline), like
every other chart's labels; the legacy Text-channel styling no longer
applies to flow labels. Visuals that styled them through the retired
Labels → "Node titles" section are folded on intake (open, save,
bundle import, example seed — `lib/foldFlowNodeTitles.ts`, beside
`structureVisualKeys`; idempotent, no storage version bump): font
family / size / weight / italic / underline / color → the Data Labels
text fields, alignment → Align, x / y → the x / y nudges; the old
radial "Distance from figure" offset has no equivalent and is dropped.

In the GEO modes (choropleth / bubble map / dot map) labels anchor to
REGIONS: a **Geography** row replaces the X/Y position rows. Its field's
values join to map regions exactly like the map's own region channel —
but INDEPENDENTLY of it, at a level auto-detected from this field's own
values, so a county choropleth can carry state-level labels (pick the
state column as Geography and a state-average column as Value). Each
matched region renders ONE label at its centroid: the first row (in
dataset order) among the region's rows whose composed Value text is
non-null supplies the text (and the Color / Size lookups), so a value
column that's blank on some rows still labels from the rows that carry
it; unmatched values, blank-value regions, and regions the projection
or focus box clips render no label. Both Geography AND Value must be
mapped for the layer to render. Single- and multi-variable Value work
as everywhere else (per-variable colors don't apply — same as bars);
when the Geography field IS the map's region field, the map's key-type
override carries over to the label join. Labels live inside the map's
pan/zoom group, so they move (and scale) with the geography. "Which
labels" (per-series endpoint selection) is hidden and skipped in geo
modes — there are no series on a map; overlap avoidance (2-D on maps —
colliding labels fan out in any direction, see §6.2), offsets,
alignment, wrap, text properties, and text background all apply.

On COUNTRIES-level label joins (auto-detected from the Geography
field's values), the Label-format dropdowns additionally offer a
Geography preset: **Full country name**. It formats any recognizable
country value — the atlas's abbreviated short name, a variant, an ISO
code — as its preferred long form ("Dem. Rep. Congo" → "Democratic
Republic of the Congo", "Congo" → "Republic of the Congo"), printing
unrecognized values as-is. It's stored as the `country-name` spec in
the same per-field `fieldFormats` store as the d3 presets (no new
config field), resolves through the same alias table the join uses
(`lib/geo/countryNames.ts`, §2's country aliases), and is hidden on
every other chart type and geography level — other dropdowns are
unchanged.

Geo modes add a **Show leader lines** toggle under Label selection
(geo-only; hidden elsewhere). When on, every label that sits
away from its region's centroid — displaced by the X/Y offsets or by
overlap avoidance — draws a straight line from the centroid to the
nearest edge of the label's box (including the text-background rect's
padding when one is drawn, plus a small gap), rendered UNDER the label
text. A label still on its centroid draws no line, so an untouched
layer stays clean. Checking the toggle reveals **Line color** and
**Thickness** inputs (thickness 0 hides the lines), each with a reset
link that appears when the value deviates from — and restores — the
theme default; the defaults come from the theme's **Maps** section
(`mapLeaderLineColor` /
`mapLeaderLineThickness`, falling back to #999999 / 1px for themes
saved before the fields existed), seeded on chart creation and flowed
through on a theme switch like the data-label font knobs. Leader lines
live inside the map's pan/zoom group with the labels.

Packed circles additionally get a **Text position** subheader with one
"Wrap label around" checkbox per CONTAINER level (top level circle,
second level circle, … — levels come from the drawn hierarchy, the
deepest all-leaf level excluded; with no grouping circles the
subheader is not shown). A checked level draws its group names on an arc
around the OUTSIDE of the circle (a `<textPath>` over an invisible
baseline arc at the rim plus a small gap); unchecked levels keep the
default placement inside the top rim. Arc placement is
COLLISION-AWARE (`lib/packArcLabels.ts`): each label starts from its
circle's most exposed side (the direction away from its parent's
center — outward for top-level circles) and rotates around the rim in
10° steps until its annular band clears every non-ancestor circle,
every already-placed arc label, and every rim label (ancestors are
exempt — a nested label legitimately sits inside them). Labels that
land on the LOWER half flip their path direction so the text still
reads left-to-right upright (the baseline shifts outward there so the
glyphs occupy the same band). Wrapping the TOP level reserves a gutter
around the pack extent so the outermost arc text doesn't clip at the
panel edge. No clear window — or text longer than ~a
half-circumference — means no label, same convention as the rim fit
check (`arcWrapLevels` in `DataLabelsConfig`).

- **Bar total** (bars only) — a bar chart layered by a stack- or
  overlay-mode channel offers one derived value under Value, ahead of
  the data set's variables and in the "Multiple variables…" checklist
  (exactly where the **Stack** scope below is offered): the sum of the
  layers in each physical bar — one sub-band of the category band, on
  one sign side, so a diverging bar's two sides total separately and a
  mirrored bar shows each side's magnitude. It is the bars' counterpart
  of the flows' Node total (`lib/barTotalLabel.ts`): the same string is
  the dropdown entry, the `{Bar total}` token and the key in the
  per-variable format / style maps, and a data set column named "Bar
  total" wins (the derived value isn't offered). Every layer carries its
  bar's total, so `{value} of {Bar total}` composes on each slice.
  Picking it starts the label where a total reads as the bar's — once
  per bar, past its end: a single Value seeds Which labels **Last** of
  each **Stack** and Placement **Outside the end of the bar**
  (layer-wide); checking it in the checklist seeds the same on its own
  `{Bar total}` label's entries. Either is movable like any label. The
  value stays listed while mapped, so a Stack → Group toggle doesn't
  empty the Value row (each sub-band is then a bar of one layer). A
  LONE composed label's Placement selects read and write that label's
  own entry (which the renderer honors first), as its Label selection
  already does; the solver's reserve extends each row with its bar's
  total so a total beside a horizontal bar reserves its width.
- **Label format** — every mapped Value takes a per-field format (the
  same preset dropdown + custom d3 spec the axes use), stored in
  `DataLabelsConfig.fieldFormats` keyed by field name. A single mapped
  field shows one format control under the Value row's disclosure;
  "Multiple variables…" shows one per selected field. A set format wins
  over the shared `decimals` fallback, and — because both modes share
  the same store — a format set in one mode carries over to the other.
  The format applies everywhere that field's label renders: row-based
  labels (scatter / lines), aggregated slice labels (bars / areas /
  pies / tile cells), and hierarchy leaf labels. Missing values still
  skip the label entirely (a null measure never renders as "0%").
  Countries-level geo charts add a Geography preset group with **Full
  country name** (see the geo-labels notes above); the option appears
  ONLY there.
  A mapped Value field is AUTHORITATIVE: on aggregating charts
  (bars / areas / pies / tiles), slices whose Value cells are all
  blank render NO label — they never fall back to the slice's
  measure. Sparse Value columns are the mechanism for labeling one
  arbitrary point (beyond first/last-per-series) without manual
  annotations, so a blank means "no label here". The measure
  fallback applies only when no Value field is mapped (or it equals
  the measure field), where labels show the slice's aggregated value.
- **Size** — the Default size input shows for a single label variable;
  the Min / Max pixel-range inputs appear only when a size source is
  mapped (a field, or the tree layouts' derived "Nesting depth"), since
  the range only takes effect then. Default size still applies to
  values the mapped source can't size (non-numeric). With **two or
  more label variables** the Default size input HIDES and the panel
  instead shows one block per variable (named by field, like the Color
  panel's slots) holding a single **Size** input: blank (the default)
  means the theme's default size — or the mapped size — and a value
  sets that variable's text to that many points regardless of either
  (`DataLabelsConfig.fieldSizes`). The stored layer-wide `fontSize` is
  untouched by the per-variable inputs and still backs blanks; it just
  isn't editable while several variables show. The solver's margin reserve
  measures with the largest configured per-variable size, the same
  conservatism it applies to a mapped size's Max.
- **Which labels** — All labels / First per series / Last per series /
  First and last per series. Endpoint selection is position-ranked along
  the chart's primary axis (rightmost = last for vertical charts,
  bottom-most for horizontal), not row-order-ranked; "series" is the hue
  field (areas) or connection field (line charts), with no mapped
  series treated as one implicit group. On a chart whose intervals draw,
  the ends run along the intervals' category axis whatever its type, in
  that axis's DATA order, vertical or horizontal alike: First is the
  first category in display order, the smallest number, the earliest
  date, and Last the other end, whichever way the pixels run — so on a
  horizontal chart whose categories are dates (they run UP the Y axis)
  Last is the latest date at the top, not the bottom-most nor the
  right-most along the measure (each label carries its row's place in
  that order as its rank, `scaleDataDirection`). A point chart without
  intervals still reads a temporal or numeric Y as no category axis. A
  one-point series counts as
  "last". Legacy saves with the old "Only show last label per series"
  toggle read as "Last per series".
  **Bars, stacked areas and multiple pies** hand the layer an explicit
  series and rank instead (`lib/labelSeries.ts`), chosen by an **Of
  each** select that sits under its label's "Which labels" and appears
  only when the marks are grouped or layered by a channel other than the
  x field (bars: a group / stack / overlay channel; areas and several
  pies: a stack channel; a single pie never shows it), and only while
  that label's choice is not "All labels" (its "Which labels" options
  then read "First" / "Last" / "First and last" so the two selects form
  one sentence):
  - **Series** (default) — the first / last category along the axis, per
    series. A series is the bar's stack + group channel values EXCLUDING
    any channel mapped to the category (x) field: hue on the x field
    colors each bar but forms no series, so a brightness-grouped chart
    colored by its own x labels every bar of the first category, not the
    first bar of every category. No distinguishing channel → one implicit
    group (single survivor).
  - **Group** (offered when a group-mode channel exists) — the first /
    last bar INSIDE each category band, in sub-band (legend) order; every
    layer of that bar.
  - **Stack** (offered when a stack- or overlay-mode channel exists;
    labeled **Pie** on pie charts) — the baseline / outermost layer of
    each physical bar, each area column's bottom / top layer, or each
    pie's first / last wedge from the arc start. A mirrored or diverging
    bar's two sides are separate stacks.
  On several pies, Series means the same wedge across the pies, so
  "First" labels every wedge of the first pie.
  On a LONE pie (a pie not along a category band — faceted single pies
  included) there are no pies to run across, so the select is hidden and
  the ends always run over each pie's wedges from the arc start; the
  choices read **First wedge / Last wedge / First and last wedge**. The
  renderer pins the scope there (`buildPieAnchors`), whatever is stored.
  A stored scope whose channel is no longer mapped reads as Series (the
  select shows Series; the stored value is left alone).
  With a single mapped Value there is one select, writing the layer-wide
  `DataLabelsConfig.labelPointsScope`. With **Multiple variables…** the
  scope is PER LABEL (`DataLabelsConfig.fieldLabelPointsScope`, keyed by
  the composed label's id), so one label can sit on the last bar of each
  STACK while another sits on the last bar of each SERIES; a label with
  no entry follows the layer-wide value. The anchors carry a series and
  rank per scope (`DataLabelAnchor.seriesByScope`), and each label's
  endpoints are classified under its own.
  With a single mapped Value there is one "Which labels" select. With
  **Multiple variables…** there is one select PER composed label (listed
  by its title under Label selection), stored in
  `DataLabelsConfig.fieldLabelPoints`; a label with no entry follows
  the layer-wide choice, so multi-field visuals saved before per-label
  selection keep their look.
  Each variable's choice places it in one or more label POPULATIONS —
  **all labels** (every anchor), **first** and **last** (the series ends;
  "First and last" = both) — and every population renders its own label
  at the anchors it applies to (`lib/dataLabelsSelection.ts`). An anchor
  can therefore carry several labels: on a stacked bar chart with the
  value set to "All labels" and the series name to "Last per series",
  every slice shows its value and the last bar's slices ALSO show the
  series name as a separate label — the direct-labeling recipe. (A
  one-point series takes the last label, plus the first label only when
  that population shows a variable the last one doesn't.)
  **Compose labels** (under Value, a group header after Label format)
  holds THE labels of a multi-variable mapping: one text box per label
  (`DataLabelsConfig.composedLabels` `[{id, template}]`). Checking a
  variable under Fields to include adds a box composing just it
  (`{A}`, keyed by the variable's name); unchecking removes the boxes
  composing just that variable. "+ Add another label" adds an empty
  box to type any arrangement of the checked variables into — `{A}
  ({B})` with literal text — and the × at a box's right removes it.
  The field checklist only decides which variables the boxes may
  name; the boxes decide what the labels are. Every box is one label
  at every anchor its own "Which labels" names, and every box gets
  its own sections — under Color, Size, Text, Box, Label
  selection (its Which labels) and Adjust position
  (alignment, angle, wrapping, overlap avoidance, bar placement, X /
  Y) — titled by its variables (`A`, `A + B`; "Label N" while it
  names none), all keyed by the label's id. A label styles AS ONE by
  default: its own color / size / font / background covers every piece;
  the rules under its Color compare against its variable's value (a
  single-variable label) or the chart's backing value (a combination).
  A lone single-variable label uses the layer-wide controls (its own
  entries, if any, win).
  **Split into individual variables** — a checkbox above the controls
  of any label naming TWO or more variables, in each of Color, Size
  and Text (`DataLabelsConfig.pieceSplits[id]`, one flag per
  section). Checked, that section expands into one block per variable
  in the label and writes the variable's own entry
  (`DataLabelsConfig.pieces[id][field]` — `color` / `colorRules` /
  `size` / `font`, keyed by the label's id and then the variable's name,
  never a joined key) laid over the LABEL's `fieldColors` /
  `fieldColorRules` / `fieldSizes` / `fieldFonts` entry — so a piece
  that only sets a weight keeps the label's family. That is the
  recipe for a bold series name beside an unbolded value, or an
  all-black label whose value alone turns green when positive and red
  when negative (the variable's own color rules, compared against ITS
  value). The label still POSITIONS as one — placement, alignment and
  Which labels stay per label — and the other sections (Text
  background, Adjust position) stay per label too. Unchecking restores
  the uniform look without discarding the per-variable entries; a
  section that isn't split ignores them entirely. A lone combined label
  gets the same per-label block so its checkbox has somewhere to sit.
  An empty box draws nothing; an empty list draws no labels. So
  "A + B, and C by itself" is the boxes `{A} ({B})` and `{C}`, and
  "the value on the first point, the value and category on the last"
  is `{value}` (Which labels: First) and `{value} {category}` (Last).
  Visuals saved before composed labels derive their list from the
  legacy state (`normalizeComposedLabels`): variables separate
  (`combineVariables === false`) → one label per field keyed by its
  name; combined → one label per legacy population (ids `arranged` /
  `arranged-first` / `arranged-last`) with its Label text and
  series-end overrides, so the chart looks the same until the list is
  edited, which persists it. Several
  labels position PER LABEL: under Position and alignment the
  Align control and the X / Y nudges become one row per variable
  (each showing its effective value — its own, else the layer's — and
  writing `DataLabelsConfig.fieldAlignments` / `fieldOffsets`), so a
  value can sit centered in its bar while the category hangs left-aligned
  off the end; the population split (All / First / Last rows) and the
  endpoint override blocks don't apply to separate labels, while position
  rules still replace a matching label's base offsets. Their per-variable
  Size / Text / Box / Color apply per label. The
  solver reserve then measures each population's widest single variable
  at that variable's alignment and offset.
  On a bar + marks combo (§3.3) each label — every separate label's
  subsection, or the primary label's Position and alignment block —
  leads with **Show on**: *Bars* or *Line* (*Points* when no
  Connection is mapped). A label with no stored choice follows the
  variables it shows: one naming a marks variable (the position
  variable drawn as marks, the Connection field, the Line / Point fill
  slot fields) sits on the line, one label per row AT ITS POINT (the
  chart's x and the position variable drawn as marks — never the Data
  Labels X / Y mapping, which the bars don't read either) and ranked
  per Connection series for First / Last (no "Of each": the bar scopes
  don't apply to it); anything else sits on the bars with the bar
  placements. A pick is stored per label key in
  `DataLabelsConfig.fieldLayers` (the single-field label keys by its
  value field) and lights the subsection dot. A label on the line has
  no bar Placement group, and a stored bar side neither locks its
  alignment nor counts as a change.
  Two or more populations present = a **split** selection, and only
  then do the controls split, one block per present population, living
  where those controls normally live rather than in this subsection:
  - Under **Value** (multi-field mode, variables combined), "Label text"
    becomes one box per population: **Label text** (the all-labels
    arrangement), **First label text**, **Last label text**. The all-labels box pre-fills with
    its own variables joined (and tracks the checklist / selects until
    hand-edited); an empty series-end box uses the placeholder — its own
    variables joined (e.g. `{series}` for a last-only series name), or,
    when no all-labels population exists and the shared text covers the
    same variables, the shared arrangement (the legacy first-and-last
    inheritance: `{value}` on firsts, `{value} {series}` on lasts). There
    is still exactly ONE "Label format" section — per-field formats are
    shared across populations.
  - Under **Position and alignment**, the Align control
    and the Adjust-position X/Y inputs each become one row / pair per
    population ("All labels" writes the base values; "First label" /
    "Last label" write the endpoint overrides). Wrap text stays a single
    shared toggle.
  With a single population nothing splits, whichever population it is:
  the layer-wide template / offset / alignment drive the one rendered
  label set, and any endpoint overrides left over from a split session
  are ignored.
  Multi-field templates compose on the row-based renderers (scatter /
  lines) AND on bar charts: each bar anchor carries a per-slice record
  (category, group values, measure, and every checked variable
  aggregated over the slice's rows — numeric sum, else first non-empty),
  so templates, per-field formats, and per-variable colors all apply to
  bar labels. Area / pie / tile labels are still pre-formatted single
  values and ignore multi-field templates.
- **Avoid overlapping labels** (under Position and alignment,
  right after Wrap text — it moves labels, so it sits with the other
  placement controls rather than with the selection of WHICH labels
  render) — colliding labels spread apart
  vertically (up or down), each staying as close to its own anchor as
  the minimum gaps allow, preserving vertical order. Stacked end-of-line
  labels are solved exactly (least total displacement); scattered label
  fields fall back to a best-effort downward sweep and may still collide
  when densely packed. GEO modes instead spread colliding labels in ANY
  direction: each moved label takes the closest free spot on rings
  around its own position (verticals, then horizontals, then diagonals,
  at one-line-height steps), so a pile of map labels fans out around
  its regions instead of forming a downward column — which also keeps
  leader lines short and pointing every which way rather than all
  upward. Displaced labels additionally PREFER open map space — ocean
  and regions carrying no data (per the map's own region join) — over
  covering data-carrying regions: within each ring an open-space
  candidate wins, and the search looks up to two rings past the first
  merely-free spot for an open one before settling, so labels near a
  coast or an empty neighbor drift there without ever flying far just
  to reach water. Non-colliding labels never move; a label with no
  free spot within ~12 rings stays put (best-effort, as elsewhere).
- **Apply to all facets** (faceted charts only; under Label selection,
  after Which labels and Of each) — checked by default: every panel
  draws its labels. Unchecking lists the chart's facet panels as
  checkboxes (all ticked at first) so the user keeps labels on just the
  panels they tick; an unticked panel renders no labels at all. It is
  PER LABEL in the same way: a single mapped Value writes the layer-wide
  `DataLabelsConfig.facetKeys`, while each composed label gets its own
  checkbox list (`DataLabelsConfig.fieldFacetKeys`, keyed by the label's
  id) so the value can label every panel while the category labels one.
  A label with no entry inherits `facetKeys` — so a visual that scoped
  the whole layer before composed labels keeps its scope — and an entry
  of "all facets" overrides a layer-wide list rather than falling back
  to it. It is also the one Label-selection control a map or a sunburst
  keeps (they have no series ends to select or scope; flow diagrams add
  their own by-direction node selection). When none of its controls
  apply — an unfaceted sunburst — the Label selection subsection is
  skipped entirely rather than shown empty. The list uses the
  same panel references the annotations' "Apply to all facets" picker
  stores (`FacetPanelRef`: the facet value in wrap mode, a `{ row, col }`
  pair in grid mode), labeled as the rendered titles are (facet value,
  row · column, the compact panel title when empty panels are hidden).
  The selection is ignored
  — every label draws — when the chart stops being faceted, so a stored
  selection never blanks an unfaceted chart.
- Bar charts — and point or line charts whose intervals draw — get a
  **Placement** group (a hairline-topped group header, styled like
  Adjust position) holding two dropdowns, **Vertical** and
  **Horizontal**, named by the screen direction they move labels in —
  so which one is the measure-axis placement swaps with orientation:
  on vertical bars Vertical is the measure-axis placement and
  Horizontal the category-axis side; on horizontal bars the reverse.
  The math is one implementation for both (`lib/labelPlacement.ts`).
- **Measure-axis placement** ("Vertical" on vertical bars) — center
  (default) / inside, near base / inside, near end / outside the end of
  the bar, along each slice's measure extent. On intervals the choices
  read **On its value** (default) / **Inside the end** / **Outside the
  end** — an interval has no base, so a stored "inside, near base" reads
  and draws as on its value. A label at one interval end is placed
  against ITS end, which points away from the other end of its own
  interval in each row (so a dumbbell that rises in one row and falls in
  the next puts each label outside its own end; ends that meet: From
  down, To up); a label showing several values against the span from the
  lowest to the highest it shows, like a bar from base to tip (On its
  value is then the middle of the span — a `{min}–{max}` range label
  centers in its bar); a label on the point against the point. **Outside
  the end hangs the label clear of the end**, on bars and intervals
  alike: the label's near edge, not its middle, sits the 4px pad past
  the end — on a vertical chart the label's bottom above an end that
  points up (its top below one that points down), on a horizontal one
  the text starting right of an end that points right (ending left of
  one that points left). Bar labels set to Outside the end moved out by
  half a line when this arrived (on horizontal bars, by half their
  width). **Inside the end (inside, near end) and inside, near base hang
  the label INTO the mark** the same way, mirrored: its near edge sits
  the 4px pad inside the mark's drawn edge — under an end that points up
  the label's top (over one that points down, its bottom; inside the
  base the reverse), on a horizontal chart the text ending left of an
  end that points right (starting right of the base). Before, the
  label's MIDDLE sat 4px inside, so the text straddled the end and an
  interval's cap, a bar's tip or its baseline struck through it; bar
  labels set to either inside placement moved into the bar by about half
  a line (on horizontal bars, by half their width). A bar or a box too
  short to hold the label still draws it there, hanging past its other
  end — there is no fit check or fallback, as for every bar label. On a
  horizontal chart every placement but the middle fixes the text
  alignment, so the Align controls hide while a label sits inside or
  outside the end there, as they do beside a vertical bar.
  **The gap is optical, and the same on every side.** The pad runs from
  the mark as DRAWN — past a stroke's half-width (an error bar's cap, a
  bar's or a box's outline, a thick bar's own 2.5 × line, a box's median
  line) or a dot's radius and half its outline (a Segment end, a point)
  — to the label's INK, not to its 1.1em layout box
  (`alignBoxToAnchorEdge`, `lib/dataLabelsLayout.ts`). A line of digits
  drawn on its middle reaches much further up than down (the middle is
  half an x-height above the baseline), so measuring the box put a label
  hung below a mark about 3px closer than one stood above it, and a dot
  or a thick cap ate into the gap; now inside / past an end and beside a
  mark (left / right, above / below) all read 4px. The ink comes from the
  browser's own metrics for the label's font (canvas `measureText`),
  else from typical sans-serif proportions (`estimateLabelInk`); a label
  with a text background meets the pad with its background's edge
  instead. The same edge rule serves every placement that hangs a label:
  bars' sides and ends, areas' Layer position, labels on intervals.
- With separate variables (Combine variables unchecked) the whole
  Position and alignment section becomes one collapsible
  subsection PER VARIABLE (titled by field, like the Color / Size /
  Text blocks), each holding that variable's Align,
  Angle, Wrap text (+ Characters), Avoid overlapping labels, the bar
  Placement pair, and the Adjust position X / Y — on a pie, that
  variable's own polar Angle / R pair sits above X / Y, where the
  layer-wide group keeps it — effective values
  shown (the variable's own entry, else the layer's), writes to the
  variable's entry (`fieldAlignments`, `fieldLayouts` for angle / wrap
  / overlap, `fieldBarPlacements`, `fieldPolarPlacements`,
  `fieldOffsets`). The layer-wide
  versions of those controls hide in this mode (they still back any
  blank). Position rules go in the subsection too — they position ONE
  label, so each variable's block ends with its own "+ Add rule"
  (`fieldPositionRules`), and there are as many links as there are
  label variables. The sunburst nudges and the area Layer
  position stay layer-wide. The pie pair is per variable because the
  radius is the only way to tell variables apart around a pie — the
  category name at the rim (R 110%) and the value inside the wedge
  (R 60%); a pixel nudge pushes a top wedge's label outward and a
  bottom wedge's inward. A lone composed label (one "Multiple
  variables…" label) reads and writes its own `fieldPolarPlacements`
  entry through the layer-wide pair, as its bar Placement does.
  Overlap avoidance is then per variable: the
  labels of variables with it on move out of EACH OTHER's way, and a
  variable with it off never moves. So e.g. the category name sits
  beside the bar while the value stays centered inside it. A variable
  beside a vertical bar loses only its own Align row.
- **Side placement** ("Horizontal" on vertical bars) —
  which side of the bar labels sit on,
  across the category axis: centered on the bar (default), or beside
  it — left / right of a vertical bar, above / below a horizontal one.
  On intervals it reads **Centered on the mark** / **Left of the mark**
  / **Right of the mark** (above / below on a horizontal chart), and the
  mark is the row's whole interval drawing — a box (whiskers included),
  a bar or the ticks reach their half-width, error bars their caps (a
  thick bar alone its stroke), a Segment end its own dot's radius, a band
  nothing — so labels set beside a box line up in a column; a label on
  the point sits beside the point (under Box, beside the box).
  Beside the bar, the anchor is the bar's EDGE (its outline included)
  plus a 4px pad, not its center, so the Adjust-position nudges measure
  from the edge and a
  label placed beside a bar keeps that distance however wide the bar
  renders (nudging from the center, a label set beside a wide bar slid
  back over it when the figure narrowed and the bar thinned). On a
  vertical bar the side also fixes the text alignment — the label
  hangs away from the bar (left of the bar ends at the anchor, right
  of it starts there) — and the Align controls hide while a side
  is set, series-end and per-variable alignments included. On a
  horizontal bar the side picks which edge of the label meets the
  anchor (above → its bottom, below → its top) and Align
  stays the user's (unless the label also sits inside or outside an end,
  which fixes it). The layout reserve for vertical bars follows the
  forced alignment and the pad so a label beside the last bar stays
  in the viewport.
- **Layer position** (areas only) — the same four placements along each
  layer's measure extent (its base — the zero baseline, or the layer
  below in a stacked area — to its top edge), plus **On the top edge**
  (default): the label sits on the line, which is how areas labeled
  before the control existed, so saved visuals don't move. On a
  vertical area the placement also picks which edge of the label
  meets the anchor, so a tall (wrapped) label stays on the side
  its placement names: inside, near end hangs DOWN from just under the
  top edge (its top on the anchor); inside, near base and outside
  the top edge stand UP from theirs (its bottom on the anchor); on
  the top edge and center stay vertically centered. The 4px pad
  applies on top, to the label's ink as for bars. Horizontal areas keep the label centered and leave
  its horizontal edge to the Align control.
- **Position rules** (Adjust position → "+ Add rule") — conditional
  X/Y offsets, evaluated against the label's backing value with the
  same condition grammar and first-match-wins walk as the text color
  rules. A matching label uses the rule's X/Y INSTEAD of the base
  Adjust-position values (they replace, never stack); non-matching
  labels keep the base offsets. The motivating case is a diverging bar
  chart labeled outside the bar ends: base Y nudges positive labels up,
  a `< 0` rule nudges negative labels down. New rules seed with the
  current base offsets (a no-op until edited). In first-and-last mode
  a matching rule wins over the First / Last label's own X/Y (the rule
  is the exception the user added); a label no rule matches takes its
  endpoint's X/Y, and an unset endpoint offset inherits the base.
  Rules belong to a LABEL, not to the layer: the link sits inside the
  subsection of the label it rules. With the variables combined that's
  the one arranged label and the rules are layer-wide
  (`positionRules`); with them separate each variable — and each
  combination — carries its own list (`fieldPositionRules[key]`) in
  its own subsection, replacing that variable's own base offsets
  (`fieldOffsets[key]`, else the layer's), which is also what a fresh
  rule seeds from. A variable's rules compare against ITS value in the
  row, the same convention the per-variable text color rules follow;
  a combination arranges several variables, so it has no single value
  and falls back to the layer's backing value.
- **Text color rules** — conditional overrides (e.g., white text on
  dark heatmap cells, black on light). They sit below the color
  swatches, separated by a hairline, with no header of their own: until
  a rule exists the whole feature is the right-aligned "+ Add text
  color rule" link, which names what it adds. The swatches above are
  the primary control, the rules the exception path. The link stays
  below the rows, so each click adds another rule, and every row can be
  removed; the condition grammar note appears once a rule does. Same
  shape as the position rules above.
- **`{Variable}` conditions** (every conditional-rule list: text color,
  position, and the Color menu's Fill / Outline / Line color rules —
  §4.1 "Color rules"). A condition
  may open with a variable in braces — `{Region} == West`,
  `{Profit} < 0` — and then tests THAT variable in the mark's dataset
  rows instead of the implicit value (the label's backing value, or
  the outline variable's). Same operators and comparison semantics
  as the implicit form; a blank cell never passes. A mark built from
  several rows (a bar slice, an area layer, a pie wedge, a heatmap
  cell, a flow node) passes only when EVERY one of its rows does, so
  `{Region} == West` colors a bar only when the whole bar is West
  rows — the rule never guesses from one row of a mixed bar. A point,
  map region, or row-backed hierarchy node tests its one row; a mark
  with no rows (a legend swatch, an implicit hierarchy container)
  never fires a `{Variable}` rule. Renaming a variable rewrites its
  `{token}` in every rule. The condition box fills its row and wraps,
  growing to fit a long rule (Enter is ignored; a condition is one
  line).
- **Compound conditions** (every conditional-rule list, including the
  axis tick-label color rules). Several comparisons join with the
  words `AND` / `OR`, any case — `{Region} == West AND {Profit} < 0`,
  `{Region} == West OR {Region} == East`, `> 5 AND < 10` — the same
  connectives as derived-variable If/else conditions; `&`, `&&`, `|`
  and `||` are NOT operators. `AND` is applied before `OR`
  (`a OR b AND c` = `a OR (b AND c)`); there is no parenthesized
  grouping. `{Variable}` and implicit pieces mix freely in one rule,
  and a multi-row mark passes only when EVERY row satisfies the whole
  condition. A rule whose pieces don't each read as a comparison is
  taken as ONE comparison, so `== Black and White` still matches that
  text; quoting (`== "Black and White"`) makes it explicit. The grammar
  note under each rule list says all of this (which words to use, that
  `&` / `|` don't work, the precedence, and the quoting escape).
- **Per-variable colors** (multi-field labels with 2+ variables) — the
  Color panel replaces the single base color stack with one color slot
  per label variable. Each variable's block also carries its own **Text
  color rules** (`DataLabelsConfig.fieldColorRules`), the same condition
  grammar as the layer-wide rules but compared against THAT variable's
  own value in the row (the layer-wide rules compare against the
  label's primary value); a matching rule wins over the variable's
  color slot, whose color is the "else". An UNCONFIGURED slot inherits the label's base
  color chain — so with a field mapped on the layer's Color channel,
  its "Vary by" dropdown reads "Main Color mapping (field)" and the
  variable's segments follow that mapping; picking it again after a
  change clears the stored slot back to inheriting. Without a Color
  mapping the default reads "— none —" (the single color; behaviorally
  identical there). "— none —" / a mapped field store an explicit per-slot
  config as before. Wrap text applies to colored labels too: the
  colored pieces line-break at the same points the plain label would
  (`wrapSegments` splits a piece that straddles a break, keeping its
  fill), with each line's start position derived from the label's
  alignment.
- **Box** — the box drawn behind each label. The **Show text
  background** toggle gates every row: **Background** (color; empty
  inherits the visualization's background), **Corner radius**,
  **Horizontal padding**, **Vertical padding**, then **Border**, a
  toggle that IS the border thickness (`textBackgroundBorderWidth`;
  off = 0 / unset, the historical unbordered box; on restores the last
  non-zero thickness, else 1px) with **Border color**
  (`textBackgroundBorderColor`, default neutral `#999999`) and
  **Border thickness** (px, step 0.5) shown only while it is on. The
  renderer strokes the background rect with them; adjacent pieces
  share one rect only when their borders match too.
- **Per-variable text properties and backgrounds** (multi-field labels
  with 2+ variables) — exactly like the Color panel: the Text and Box
  subsections REPLACE their layer-wide controls with
  one collapsible block per variable, named by field. Each block shows
  the variable's effective values (its own entry, else the layer-wide
  value the single-variable panel edits) and writes only that variable's
  entry; a control's reset link drops it back to the layer value:
  - Text: **Family**, **Weight**, and the **Style** I / U
    toggles, applying to that variable's text alone
    (`DataLabelsConfig.fieldFonts`, sparse per key).
  - Box: the **Show text background** toggle, then Background color,
    Corner radius, the two paddings, and the Border rows, applying
    behind that variable's text alone
    (`DataLabelsConfig.fieldBackgrounds`) — so a label can carry a boxed
    category beside an unboxed value. At render time adjacent
    pieces with the SAME effective background share one rect (so a
    label whose variables all follow the layer keeps the one
    whole-label box it always had — literal text between variables
    follows the layer too), and a run with a different background, or
    none, gets its own rect or a gap; wrapped lines are boxed per line.
  A variable's size / font / background / color all resolve per piece:
  the label's `<text>` keeps the layer-wide styling and each piece's
  `<tspan>` carries only what differs, so a label whose variables all
  inherit renders exactly as before. Mixed-size pieces share one
  baseline; line steps come from the label's own size. The overlap and
  edge-alignment boxes measure such a label at its largest piece size
  (conservative, like the width heuristic). These apply wherever
  multi-field labels compose (row-based renderers and bar anchors); the
  pre-formatted area / pie / tile / geo labels ignore them, as they do
  per-variable colors.

When data labels are mapped — position field(s) AND a value, the same
gate that renders them; a chart drawing no labels reserves nothing —
the solver reserves extra right-margin
space if the rightmost label would extend past the plot edge (labels on
a chart's intervals included, `x + interval` too, a ± bound measured as
though it were a column). The
amount is estimated from the longest formatted value × font size ×
0.55 × alignment fraction (full width for left-anchored, half for
center, none for right-anchored), minus the existing default right
margin. Same heuristic the legend uses for its dynamic width. With an
endpoint selection active, the reserve is computed per active endpoint
profile (its template / offset / alignment) and the sides take the max
— so a wide `{value} {series}` last-label template gets the right-edge
room it actually needs. Position rules contribute one extra profile per
rule (its X offset over the base template / alignment), so a rule that
pushes matching labels past an edge still gets margin — a per-variable
rule over that variable's own profile, so its template and bar side
still drive the width. A Placement that hangs the text sideways is
mirrored: beside a vertical mark the label takes the forced alignment
and the pad; outside the end on a horizontal chart it reserves the full
width plus the pad on the side its ends point — a bar's sign (both on a
mirrored axis), an interval label's ends row by row.

---

## 7. Labels (titles)

**Font sizes are points.** Every font-size number in the app — titles,
tick labels, data labels, legends, captions, annotations, the text
channel — is a point size, matching what Office/print tools mean by
"size 12". Rendering converts once at the resolution boundary
(`lib/fontUnit.ts`, 1pt = 4/3px per the CSS definition; stored configs
are never converted — the numbers' unit is pt by definition). Combined
with the physical export sizing + DPI stamping (§14, "Export & embed"),
a chart exported at 6×3in with size-12 axis labels drops into a
presentation with text exactly matching 12pt body text. Layout and
measurement code stays in px; the pt→px conversion happens inside
`resolveTitleFont` / `resolveTextFont` / `resolveLabelSize` (and
`resolveTickFontSizePx` for per-axis overrides), so anything
downstream of those resolvers never sees pt.

The Labels panel covers chart title, subtitle, x-axis title, y-axis
title, and facet/legend titles. Each title has:

- A text field. For the x- and y-axis titles the box SHOWS the chart's
  automatic title as its real value (not a placeholder) while no title
  is stored — the mapped variable's name (the Length variable on a
  bar's measure axis, "Count" / "Density" on a histogram's, the R
  variable on a radar), following a re-mapped variable live. The first
  keystroke stores the box's text as the title. Clearing the box stores
  an empty title (no title drawn; it does not snap back). A
  right-aligned **reset** link, shown only while a
  title is stored, returns to the automatic text. Hiding a title
  outright is the Titles shown box's job (below).
- An alignment control (Left / Center / Right glyph buttons).
- Font override (collapsed disclosure with family / size / color).
- Position offset (X / Y in px) — see §6.4 for the auto-grow rule and
  the Y sign convention (positive = up).
- Y-axis title only: a "Read horizontally" toggle that un-rotates the
  title from -90°.
- On a chart that draws no x / y axis — flow diagrams, the tree layouts,
  maps — that axis's title row is **greyed out, not hidden** (text box and
  styling disclosure disabled; a note says so when both are). Stored
  values are left alone and don't light the subsection's dot. Polar
  charts keep both live: the pie bands and the radar's R axis draw from
  them.
- Chart title only: an **Add prefix** checkbox (between the Style row
  and Adjust position). Checking it reveals a **Prefix** text box and a
  font editor (family / color / size / weight / style — no alignment)
  for the prefix alone, so a house style like "**FIGURE 5.** Distribution
  of …" is one title with a bold run in front. Unset prefix font fields
  inherit the theme's **Title prefix** defaults (Settings → Themes →
  Text: family / color / size / weight / style, each falling back to the
  Main title font), and those in turn inherit the title's effective
  font. The prefix is drawn before the
  title's first line, separated by one space, in the SAME text run, so
  the title's alignment and position offset place prefix + title as a
  unit: a left-aligned title nudged 10 px starts at that same x whether
  or not it has a prefix (the title text itself shifts right by the
  prefix's width). Unchecking hides the prefix but keeps the typed text
  and font for a later re-check; a checked prefix lights the Title row's
  changed dot. A prefix with an empty title still renders (the title
  band exists for typed text OR an active prefix).

**Multi-line titles grow up.** Shift+Enter breaks a title into lines.
The chart title, subtitle and facet panel titles keep their BOTTOM
line where a single line would sit — the same distance from the
subtitle / plot / panel below it — and stack the earlier lines above,
reserving one line of room per extra line at the top (the plot gives
up that room in Fit mode; the canvas grows in Scroll mode). Legend
titles follow the same rule: a right / left legend lifts by the extra
lines so its entries and the title's bottom line stay put (a bottom
legend already grows upward; a top legend has nothing above it to grow
into, and an inside legend is pinned by its coordinates, so those keep
flowing down). X- and y-axis titles are unchanged. See LAYOUT.md §7.

**Long chart titles stay in view.** A chart title or subtitle longer
than the plot is not cut off at the plot's edge. Beside a left / right
legend it runs on over the blank band above the legend — the legend
column is title room — and when it would still leave the figure it
slides just far enough to stay in view: a centered title wider than the
plot shifts toward the legend's side, a left-aligned one slides left
only when it would run off the right, and one wider than the whole
figure keeps its aligned edge in view. Alignment is untouched whenever
the text fits where it is, and a Shift+Enter line break is still the
way to make a long title wrap. Exports carry the title the same way.
See LAYOUT.md §7.

The alignment control positions each title against the PANEL's plot
span, never the canvas — so left-aligning parks the text at the plot's
edge, not the image's. For the y-axis title its meaning depends on the
orientation, because the two orientations give the words different
directions to run in:

- **Rotated (default)** — the title reads bottom-to-top between the
  two ends of the axis, so alignment picks which end it reads FROM:
  Left starts the title at the panel floor, Right finishes it at the
  panel ceiling, Center centers it on the panel.
- **Read horizontally** — the title reads left-to-right in a block
  that always sits centered on the axis, so alignment does what align
  buttons do to prose: it aligns the WRAPPED LINES against each other
  (Left flush-left, Center centered, Right flush-right). The block's
  box doesn't move — its right edge stays against the tick labels, in
  the left chrome reserved for it, and only the anchor slides inside
  that box. Parking an upright title at the top or bottom of the axis
  is the position offset's job (below), not alignment's.

The panel opens with a **Titles shown** subsection: one checkbox per
title the chart can draw — Title, Subtitle, X-axis title, Y-axis title
(each axis only when the chart has that axis), the facet titles when
faceted, and one per legend-title row (a shared-field legend group is
one checkbox). Facet boxes mirror the facet subsections: a wrap or
single-axis facet has one **Facet titles** box; a both-axes grid has
**Facet titles (column)** and **(row)** boxes, plus **(panel)** when
Hide empty panels is on. Each layout reads only its own boxes, so a
box unchecked in one shape never hides titles in the other. A hidden
facet strip or panel band reserves no space (scale sharing is
unaffected). All are checked by
default. Unchecking a title stops the chart drawing it AND reserving
space for it (the layout treats it exactly like a blank title — no
title band, no axis-title gap, no legend header), and removes that
title's editor row from the subsections below; a subsection whose rows
are all unchecked disappears. A hidden chart title takes its prefix
with it. The typed text, font, alignment and offsets are kept, so
re-checking restores the title as it was. Stored as a sparse
`labels.hiddenTitles` map keyed by title slot (absent = shown);
renderers read titles through `visibleLabels` / `shownLegendTitle`.
Hiding a legend title blanks only its header: same-field legends that
were split apart by distinct titles stay split. The subsection's
changed dot lights while any offered title is unchecked, and styling
on a hidden title doesn't dot its own subsection.

After it come four collapsed-by-default subsections:
**Primary titles** (the Shift+Enter hint, Title, Subtitle), **Axis
titles** (X-axis, Y-axis), **Facet titles** (present only when a
facet channel is mapped; a grid split shows the Column and Row title
rows plus — when Hide empty panels is on — the textless **Panel
titles** row, see §4.5a; otherwise the single Facet title row), and
**Legend titles** (present only when legend channels are active;
one row per legend, a shared-field group counting as one). Title rows
are one line each with no divider between them; a row opened to show its
font settings ends them with a hairline before the next row.
Each subsection header carries the standard changed dot (§4.6) when
any row inside deviates in STYLING — a font override, a non-center
alignment, a non-zero orientation, a side placement, wrapped text, a
position offset, or the y-axis "Read horizontally" toggle. Typed title TEXT is
content, not styling, and never lights a dot.

**Placement.** The per-panel facet-title rows — the single **Facet
titles** row of a one-variable (wrap) facet, and the compact-grid
**Facet titles (panel)** row — lead with a **Placement** select:
**Top** (default), **Left** or **Right**. Top is the band above each
panel. Left / Right move the title into a band beside its panel, at the
cell's outer edge (outside the y-axis tick labels, whichever side that
axis is on), where it reads VERTICALLY by default — bottom-to-top on
the left, top-to-bottom on the right, like a y-axis title. A side
placement adds a **Read title horizontally** checkbox under the select;
checked, the title stays upright and the band widens to the widest
title (plus padding) so it never clips. While the title reads
vertically the horizontal Align and Angle rows are hidden (they cannot
apply to it); its position along the panel is the **Vertical align**
row (top / middle / bottom of the panel's plot rect), which a side
placement always shows. An upright side title shows both Horizontal
align (within the band) and Vertical align. The band is real layout —
the solver reserves it in every cell's chrome, so a side title never
overlaps the plot and the panels shrink to make room. The compact-grid
panel row layers over the shared facet placement like its other
settings. The half-pair strips (row-only / column-only grids) and the
two-variable grid's column / row header strips keep their fixed top /
left positions and offer no Placement. A side placement lights the
changed dot; stored sparsely (`labelsConfig.titlePlacements`, absent =
top).

**Wrap text.** Every facet-title row (the single **Facet titles** row,
and the two-variable grid's **row**, **column** and **panel** rows) has
a **Wrap text** checkbox under Angle. Facet titles come from the data,
so there is no textbox to type a line break into; checked, each title
longer than the **Characters** box beneath it (default 20, minimum 1,
with a Reset link once changed) breaks onto lines at the space or
hyphen nearest that length — the same rule as Data Labels' Wrap text:
never mid-word, so one long word stays whole on its own line. The
layout makes room for the lines: a per-panel title's band grows by one
line step per extra line of the tallest title (upward for a top band,
outward for a vertical side band; an upright side band narrows to its
widest line), the column strip grows taller the same way with each
title centered in it, and the row strip is as wide as its widest LINE,
so wrapping a long row title gives width back to the panels. A wrapped
row title keeps its Vertical align edge (lines hang from the top,
center on the middle, or stack up from the bottom). Titles shorter than
the length are untouched. "Color by facet" still keys on the facet
value, not the wrapped text. Unlike the other facet-title settings the
grid's row / column / panel rows do NOT inherit wrapping from the
shared facet-title slot: each row's checkbox is the only thing that
turns its own wrapping on or off. Wrapping lights the changed dot;
stored sparsely (`labelsConfig.titleWraps`, the line length per slot,
absent = one line).

**Facet titles stay on the canvas.** Whatever a facet title's
placement, position offset or angle, it never runs off the canvas:
after laying the chart out, the solver measures every facet title's
drawn extent (per-panel labels and the grid's header strips, offsets
and rotation included) and, if any would leave the canvas, grows the
outer reserve on that side by the overshoot and lays out once more
(LAYOUT.md §8, "Facet-title keep-in-view"). The title keeps its place
relative to its panel; the figure shrinks (fit mode) or the canvas
grows (scroll mode) to make room — the same contract as an axis title
nudged away from the plot. Inside a fixed canvas (Aesthetics → Canvas
size) the same reserve keeps the titles inside the canvas rect.

Facet **row** titles (the left-strip labels — the grid-split Row
titles row, and the single Facet title row when only the facet-row
axis is mapped) additionally expose a **Vertical align** control
(top / middle / bottom, default middle) alongside their **Align**
control, which is relabeled **Horizontal align** there. It lines
the title up with the panel's own y-axis tick LABELS — top with the
top-most label, bottom with the bottom-most, middle centered — so on a
categorical y-axis "bottom" sits level with the last category label
(inset half a step from the plot edge, matching the `scalePoint`
padding), not below it. Because each row aligns to its own labels,
rows of differing heights line their titles up as chosen. A non-middle
value lights the changed dot like any other styling deviation. Column
and panel titles sit in thin bands where top/bottom is meaningless, so
they keep the single "Align" control only.

Every facet-title row additionally exposes an **Angle** number
input (degrees, clamped to -180…180, default 0, "°" suffix) directly
below the alignment control(s). It rotates the facet titles about
their anchor point — e.g. 90° reads a wrap panel's title vertically so
it can label the panel's side — and applies to wrap panel titles, grid
column / row header strips, and compact-grid panel titles alike. In a
grid split the per-strip / per-panel rows layer over the shared facet
angle exactly like alignment (a per-strip value wins; unset falls back
to the shared facet-title angle). The rotation is paint-time only: the
layout solver's title band does NOT grow for the rotated extent, so
steep angles are typically paired with a position offset to place the
title where it should sit — but the rotated extent does count toward
the keep-in-view pass above, so an angled title can never leave the
canvas. A vertical side-placed title (Placement Left / Right without
"Read title horizontally") hides the Angle row: its structural ±90°
rotation wins. A non-zero angle lights the changed dot. Non-facet
titles do not offer the control (the y-axis title keeps its dedicated
"Read horizontally" toggle instead).

**Color by facet.** A checkbox directly under the facet-title font
editor's Color row (in a grid split, under the column and row editors;
one shared setting) gives every facet value its own title color, with
one swatch per value (`facetTitleColors`, keyed by the value). While
checked, the editor's own Color row hides; unchecking keeps the picks
but stops applying them, and only the checked state lights the changed
dot. An unpicked value's title uses the slot's title color — EXCEPT when
the facet variable (wrap, row or column) is also the Color variable:
then it defaults to its marks' color, as the text-palette entry at the
same palette position its marks use (the pairing data labels use; a
theme with no text palette gives the exact mark color, and a custom
Color pick carries over as-is). That default is worked out at render
time (`facetTitleLinkedColors`), shown in the swatch, never saved, and
follows later Color changes; a pick on the swatch overrides it.

---

## 8. Legend

The Legend panel's subsection for where the legend sits, its size and how
its entries run is **Position and arrangement** (once "Legend
properties").

**Legends shown.** One row per legend, in the order the legends draw.
A combined legend (see "Combine legends with same variables" below) is
ONE row, named by its parts ("Color · Shape · Size"):

- Its box shows or hides the whole legend. While some parts are off it
  shows a dash, and clicking it from the dash shows every part again.
- The chevron after its name opens a box per part, on a hairline under
  the name (open or closed is not saved). Unticking a part drops it from
  the legend: the swatches stop varying by it, and the other parts keep
  the legend.
- While some parts show, the closed row strikes through the ones that
  are off.

The rows come from the legends as planned with nothing hidden, so a
legend or a part switched off keeps its row and its place. A legend the
chart never draws has no row (Shape on a pie, which draws no glyphs; a
part's look the chart doesn't show), and a legend drawn always has one.
With "Combine legends with same variables" off, each encoding is a row
of its own again.

**One plan for the legend and the panels.** Which legends draw, and what
each holds, is planned once for the chart (`store/legendPlan`): the
Legend draws from it, and the Legend and Labels panels read it through
`useLegendView` (`lib/legendView`) — the "Legends shown" rows and their
names ("Line color", "Point outline thickness"), the legend title rows
(one per legend drawn), the boxes while legends are formatted
separately, and whether "Combine legends with same variables" has
anything to combine (some variable has two legends drawn uncombined).
No panel works out its own list of legends, so none can offer a control
for a legend that isn't drawn. The legend-against-chart test
(`legendVsChart.smoke.test.tsx`) holds each drawn legend to a box and
each ticked box to a change in the legend. Nothing new is stored: each part
is still its own key in `legendConfig.hidden`. (Chosen from three
sketches on 2026-12-08, over toggles in the row and over a separate
"Legend order" subsection.)

**One key per "Vary by".** A legend entry — its "Legends shown" box, its
title, its title's font, its place in the legend order, its own box and
swatch settings — is stored under the dropdown that varies it
(`lib/legend/entryKeys`): a shelf channel's name (`hue`, `outlineHue`,
`shape`, …); `<menu>:<part>` for a part's own row (`color:line`,
`opacity:border`, `saturation:areaPointFill`, `pattern:violinFill`,
`dash:intervalLine`); `thickness:<stroke>` for a thickness
(`thickness:line`); `label:color` for the data labels' color. So a Line's
color and its opacity are two boxes, and two legends never share a
switch. On an area chart the ring around the points is the Outline color
row's, so its box is `outlineHue`. The keys are constants, never user
values, so they are safe to store (as the `legend:*` font keys are).

Charts saved before 2026-12-09 keyed a part's every look by the part
(`partLine`), an interval side's by the side (`intervalFill`), a
thickness by the stroke (`lineWidth`), the rug and density curve as
`rug` / `densityCurve`, the data labels' color as `dataLabelColor`. The
visuals v20 → v21 step (legend draft v5 → v6, labels draft v1 → v2;
`lib/storage/legendKeyMigration.ts`) copies each old key's value — a
hidden flag, a title, a title font, an order place, a box or swatch
setting — to each of its entries that has none of its own, and drops the
old key. On an area chart a hidden Point outline also hid its ring, so
that flag reaches `outlineHue` too (the visual step only: the legend
draft alone can't see the chart). The step is context-free and
idempotent, so it also runs on every intake (`structureVisualKeys`): an
export, a seed, a stale draft or a settings patch written with the old
keys arrives rekeyed.

**Legend order.** With more than one row under "Legends shown", each row
has an up and a down arrow (as the levels of a variable do in Fields).
They set the order the legends draw in; a combined legend's arrows move
it whole. The rows' keys are stored first to last as
`legendConfig.order`, a combined legend's parts side by side, so they
stay together when legends stop combining. A legend takes the earliest
place any of its keys holds (a combined legend answers to every channel
it shows), and a key not listed follows the listed ones in the automatic
order. Moving the rows back to the automatic order stores nothing
(`legendOrderPatch`, applied by `orderLegends` in the planner).

**Format legends separately.** A checkbox at the bottom of "Legends
shown", under a gray line (after "Combine legends with same variables"
when that shows). Offered with more than one row; off by default
(`legendConfig.separate`). Checked:

- Every legend draws as a **box of its own** instead of one box holding
  them all.
- **Position and arrangement**, **Box** and **Legend text** each show
  one collapsible sub-heading per legend (named as its "Legends shown"
  rows are, e.g. "Color · Shape"), holding the same controls for that
  legend alone, as the Data labels panel does per label variable. Under
  Legend text, **Align break labels** shows only under a legend that
  draws a gradient bar, and the **Edit legend titles →** link stays
  one link for the whole subsection.
- A legend's own settings are stored sparse under its lead key in
  `legendConfig.perLegend` (`LEGEND_OWN_FIELDS`; read through
  `legendOwnConfig`, written through `legendOwnPatch`). A setting it has
  not set follows the shared one, so checking the box changes nothing but
  the boxes. The text font goes field by field: a font field the legend
  has not set follows the shared font's, which its control shows as the
  inherited value, and a legend whose font fields are all cleared stores
  none. Two shared settings are not followed, because they fit one
  box only: a shared floating X / Y (each legend starts at the side the
  shared box floated from) and a shared fixed height.
- Legends at the same side share it in the legends' order: stacked at the
  left / right, side by side at the top / bottom (`legendGroupFrame`).
  Top and bottom groups span the page; left and right ones flank the
  chart between them. A legend given an X or a Y floats over the whole
  chart, above the other legends: the columns and bands they take are
  room it may sit in, so one floated from a side it shared keeps its
  spot there and moves only by what was typed. The chart makes room
  only for a floating legend that passes the page edge
  (`SeparateLegendsLayout` / `FloatingLegendsArea` in ChartCanvas;
  `room` in `computeInsideExtras`).
- Each box publishes its own measured width, height and position
  (`legendBoxMeasures`), so each legend's inputs show its own
  placeholders.
- Unchecking returns to the one shared box and its settings; the
  per-legend settings are kept for the next time it is checked.
- The legend alone (a split embed's legend part) stacks the boxes in
  order.

Position options: Right, Left, Top, Bottom. Each is where the legend
**starts**; there is no separate "Custom coordinates" option. Under the
picker, at every position, are two number inputs labeled "X" and "Y":
the legend's top-left corner as a fraction of the plot ((0, 0) its
bottom-left corner, (1, 1) its top-right; outside 0–1 is beside the
plot).

- While neither is typed the legend sits at the picked side, laid out
  beside the chart as before, and X / Y show where that is as their gray
  placeholders (measured from the rendered legend,
  `currentRenderedLegendPlacedAtom`).
- Typing or stepping either one moves the legend from that spot: it now
  floats at X / Y, and the other input fills with the number it had.
  Stored as `position: "inside"` with `insideFrom` (the picked side, which
  the picker keeps showing) and `insideSeed` (the starting X / Y).
  Nothing else moves at that moment: the box keeps the picked side's
  automatic margins and (from Right / Left) its column width, and the
  floating layout keeps that side's 30 px gap from the canvas edge
  (`legendEdgeBuffers`; the other sides, and old custom-coordinates
  legends, keep 10 px). Typing the number an input already shows changes
  nothing, and stepping back onto the starting spot returns the legend
  to the picked side.
- A changed X or Y has a reset link back to its starting number; with
  both back, the legend returns to the picked side itself.
- Picking a Position always puts the legend on that side and drops any
  typed X / Y.
- A chart saved with the old "Custom coordinates" option keeps its
  placement. Its picker reads Right, and its X / Y reset to the old
  defaults (X automatic in the plot's upper-right corner, Y 0.98).
- The theme sheet's Legend → Layout offers the same four sides.

The rules are `legendCoordinatePatch` / `legendCoordinateResetPatch` /
`legendStartPatch` in `lib/legendEdits.ts`; a settings patch goes through
the same ones (an `insideX` / `insideY` sent for a legend on a side floats
it from that side).

**A floating legend stays in view** (`computeInsideExtras` in
ChartCanvas, and the position clamp in `legendSections`). X / Y place
the legend's top-left corner as a fraction of the plot, and values
outside 0–1 put it beside the plot. When the box would pass the canvas
edge:

- The chart gives up room on that side. Because the position is a
  fraction of the plot, padding a side by `e` moves the legend by only
  a fraction of `e` — all of it when the legend is anchored at that
  edge of the plot, none at the opposite edge. Where padding moves the
  legend efficiently (X ≥ 0.7 for the right side, Y ≤ 0.3 for the
  bottom; always for the left and the top, which only come into play at
  X < 0 and Y > 1) the room is exactly what brings the legend 10 px
  inside the edge.
- Where it does not — a tall legend at the default Y of 0.98, a wide
  one near the plot's left edge — the room tapers to nothing, the plot
  keeps its size, and the legend itself slides to the canvas edge. (The
  exact answer there would be fifty pixels of padding per pixel of
  legend, which used to collapse the chart when a legend gained a row.)
- Nothing is switched on at a threshold, and no side takes more than
  the plot has, so moving the legend or growing it never steps the
  chart. A legend taller than the canvas is capped at the canvas height
  (less its edge buffers) and scrolls inside itself.

**A legend too big for the page gives way; the chart does not leave
it.** An outside legend takes the room it needs along the axis it shares
with the chart — its height on top or bottom, its width at a side — and
the chart takes the rest, down to the smallest area it still fits: its
titles and margins around a plot squeezed to nothing (the solver's
`fitFloor`, LAYOUT.md §18). Past that the legend shrinks and scrolls
inside itself. Several legend sections stacked in one column on top of a
chart can be taller than the whole page; that used to push the plot off
the bottom and raise a scrollbar. A legend that fits is untouched.
("Legend columns" below is the way to make a tall legend short.)

**The legend lines up with the plot as it was laid out.** A side legend's
top sits on the plot's top edge, a top legend's right edge on the plot's
right edge, a bottom legend under the plot's middle, and an inside
legend's X / Y are fractions of the plot — the plot the layout solver
actually produced (`currentRenderedPlotInsetsAtom`), not the base
margins. So it stays aligned when long tick labels, a nudged title or a
facet strip move the plot (LAYOUT.md §18). With no chart beside it (a
split embed's legend) it falls back to the base margins.

**Legend width** (its own group between Position and Orientation)
fixes the legend box's width. The number input takes px, in, or cm
(a unit picker beside it; inches and cm convert at the standard
96 px/inch, and the stored value is always pixels — the unit only
changes what the field shows). Blank = auto, the content-sized width
the legend has always had; the field's placeholder shows that
rendered auto width, and the first spinner click or arrow key steps
from it rather than from 0 (focusing alone changes nothing). Clearing
the field, or the reset link, returns to auto. A fixed width applies in every
position and overrides the auto estimate and the viewport caps that
otherwise bound multi-column legends. That auto width budgets from
MEASURED text (canvas `measureText` of every label and title at the
legend's resolved fonts, re-planned once webfonts finish loading) rather
than a per-character estimate, so a wide face never clips a title's
last letter. When the box becomes too
narrow for its text, labels WRAP onto extra lines — stacked entries
stop truncating with an ellipsis, and horizontal entries shrink to
fit the row instead of pushing it wider. (The "legends grow rather
than wrap" rule describes AUTO sizing; an explicit width is the user
asking for wrapping.) A wrapped entry keeps its swatch on the label's
FIRST line — centered on that line, whatever the swatch's height — not
floating at the vertical middle of the whole wrapped block; single-line
entries look exactly as they always have. Image export reproduces each
wrapped line and the swatch placement. A section TITLE that wraps
(Shift+Enter, or a fixed width narrower than the text) grows UP: a
right / left legend lifts by the extra lines so the title's bottom line
and the entries stay where a single-line title puts them (§7).

**Legend height** (its own group right after Legend width) fixes the
legend box's height, with the same px / in / cm picker, px-truth storage,
and auto placeholder (the legend's natural height at the default 4 px
between entry rows; the first step starts from it). The extra or missing
height goes into the gap between STACKED entry rows — every vertical
entry list, including entries wrapped into columns — so a smaller height
pulls the entries closer together and a larger one spreads them out.
Section titles, the title-to-entries gap and the gap between sections
keep their spacing. The gap is solved by measurement (content height is
linear in the gap, so the legend measures it at two gaps and solves) and
may go negative, but never past 30% of the shortest row, so labels can't
pile onto one another; past that floor the content overflows the box.
Horizontal entries and gradient bars have no row gaps to adjust, so there
the setting only sizes the box. Blank / reset returns to auto.

Both inputs' spinners and arrow keys stop where the legend stops changing.
Width bottoms out at the narrowest box in which every label still wraps
only between words (the widest word or title, plus swatch and padding) and
nothing spills out of the box; height bottoms out at the rows' tightest
spacing (the natural height when there are no row gaps). The legend
measures both after each render while the Legend panel is open. Typing
a smaller number is still allowed.

**Box** (its own subsection right after Position and arrangement) styles the
legend box: **Background** — **Theme default** (with a swatch of the
theme's color, or "(transparent)") or **Custom**, which shows **Color**
and **Opacity** (0–1; 0 = transparent) beneath it. Theme default stores
nothing and follows Settings → Themes → Legend → Box LIVE, so a theme
edit (or a theme switch) restyles every chart left on it; Custom stores
`legendConfig.background` `{ color, opacity }` and starts from the
theme's look (opaque, when the theme's is transparent). There is no
separate Transparent choice: a transparent box is opacity 0, in the
theme or in Custom. While legends are formatted separately each legend
picks its own; one that picks Theme default under a Custom shared box
stores `background: null` so it doesn't inherit the shared pick. Then
the **Border** toggle (`showBorder`; a 1px
solid border), and — only while Border is on, since the radius rounds
the border — **Corner radius** and **Border color**. Last comes
**Margins** (its own headed group): **Top / Right / Bottom / Left**, the
space in px between the box's edge and its contents, whether or not the
border shows. A blank side inherits: the theme's margin for that side
(Settings → Themes → Legend → Box → Margins, `Theme.legendPadding`,
followed LIVE — never seeded, so a theme edit moves every chart that left
the side blank), else automatic (12 px for an inside legend, 16 px
outside — `LEGEND_AUTO_PADDING`). The inherited value is the placeholder,
so the first spinner step starts there; `0` is flush. Stored sparse in
`legendConfig.padding` (a cleared side is deleted; read via
`resolveLegendPadding`), applied inline on the inner box, and fed to the
side-column width estimate; the fixed width / height probes measure it
from the DOM. A set side dots only when it differs from what it would
inherit. Its settings dot is the `box` group of
`explainLegendCustomization`.

**Orientation and Legend columns are independent controls, and each
owns exactly one axis of the layout.** Orientation (a Stacked /
Horizontal segmented toggle) governs how the ENTRIES flow inside a single legend
section. "Legend columns" (1–6) governs how the SECTIONS themselves
are arranged, and nothing else does: `1` — the default — always means
one column, so several legends stack whatever the position or
orientation; `N > 1` packs the sections into N content-hugging
columns, balanced by count, separated by the "Column gap" (px, may be
negative, so columns can be pulled together or overlapped). Every
combination is therefore expressible — notably two horizontal legends
stacked in one column, and any column count at the top / bottom
positions.

The one exception, because it can't be otherwise: when a SINGLE
legend is mapped, columns > 1 wraps that legend's entry ROWS across
the columns instead of packing sections, which requires stacked
entries — so the orientation reads as Stacked there regardless. A
quantitative gradient / ramp section is a bar rather than a list, so
it has no rows to wrap and opts out entirely.

**Multiple legends mean the swatches line up with each other
vertically.** Whenever ≥2 sections render with stacked entries, every
section's entry block pins to the legend's left edge (instead of
following its title alignment, which continues to govern the title
itself), and every entry's swatch graphic centers inside one shared
fixed-width column — the widest swatch across ALL the sections,
whatever mix of swatch kinds they draw (color rectangles, shape
glyphs, size circles, length segments, pattern tiles). Swatches share
one vertical axis and labels start at one shared x, within a column
and across packed columns alike. A single legend keeps the historical
title-relative alignment and content-hugging swatches; horizontal
orientation flows entries in rows, where a shared vertical swatch
column has no meaning.

A **left-aligned legend title lines up with the entry labels** (the
text beside each swatch), not with the swatch column's left edge —
the title indents by the measured label-start x of the section's
first entry, whatever the swatch kind, size, or shared swatch-column
width. Sections with no swatch column to the left of their labels
(gradient bars, label-under-swatch horizontal groups) keep the title
at the section's left edge. Center and right title alignment are
unchanged.

Channels mapped to the **same field** combine into one legend section
with composed swatches (color + shape + pattern + opacity). The
combined-section title defaults to the field name; users can
override per-channel. Combining is a **toggle**, not a law: "Combine
legends with same variables" (`combineSameVariable` on the legend
config, default on) sits under the "Legends shown" group and appears
only when some field actually IS shared by more than one channel.
Turning it off skips the field-level merge entirely — each channel
emits its own section, as if it were the only encoding on that field —
so the "leading channel" rules below (the Swatches groups, say) apply
only while the toggle is on.

**Entry order on stacked vertical bars.** A categorical section lists
its levels in the Fields panel's level order — the order grouped bars
run left to right. On vertical bars whose leading layout channel (the
first mapped of Color, Pattern, Brightness, Opacity, Saturation) is on
Stack, the list is reversed, so the top entry is the top of the stack.
The reversal is skipped when nothing visibly stacks: every Stack channel
shares its variable with a Group channel (Color → Stack and Pattern →
Group, both on `category`), so each bar holds one slice and the bars sit
side by side (`stackHiddenByGrouping`, `lib/stackMode.ts`).

**The intervals' legend.** Encodings get legends, the intervals' parts
included (`lib/intervalLegend.ts`). Whenever the Interval fill or the
Interval line varies by a variable — a real one, or "Intervals" (§3.3) —
through a menu whose encoding draws a legend for the points (Color,
Opacity, Saturation, Brightness, and Pattern: the fill's pattern, the
line's dash) or through Size (the line's thickness), the legend has a
section for it, titled by the variable
("Intervals" for the derived one, its entries named "from – to"), each
swatch drawn as the interval mark looks through the same paint the
layer draws with: a body (the Interval fill, its opacity and pattern,
outlined in the Interval line where the level draws one) or a line (the
Interval line, its opacity and dash) — a box's whiskers a line under
its body. Only an explicit pick counts: untouched, both parts follow the
Color variable, which the Color legend already decodes, so an untouched
chart gains no section; a pattern or dash counts once some level draws
one. Both parts on one variable are one section. A part on a variable
another section already shows:
- FOLDS into it while it shows the same thing (an Interval line whose
  per-level colors are Color's draws no duplicate) — the rule the rug's
  and the density curve's color-slot legends follow;
- otherwise, when only the Interval line differs (Color on `division`,
  one error-bar color edited), the line is drawn THROUGH that
  section's swatches — each category's glyph with its interval line
  across it, in the line's own color, opacity and dash, as a line chart's
  swatch draws its line — so one section decodes both, the way an
  Outline color on Color's variable composes into Color's swatches
  (`CombinedSection.intervalLine`);
- a fill that differs keeps a section of its own, placed right after
  that one (a body can't be drawn through a point's swatch).
A title of its own on the part, distinct from that section's, keeps it
apart too. "Combine legends with same variables" off: none of this folds
or composes — each part draws its own section, and the Interval fill and
the Interval line on one variable are a section each (combined, they
are one, unless each is given its own distinct title). A part on a
variable no other section shows (Color moved from `division` to
`priority`, the error bars still on `division`) always draws its section,
so the chart says what the error bars' colors mean. Each part is offered
separately like any legend (see "Mark legends in the sidebar", below):
a "Legends shown" toggle for each of its "Vary by"s (**Interval fill
color**, **Interval fill pattern**, **Interval line color**, **Interval
line dash**, **Interval line thickness**, …), folded or not; a title row
of its own (a section showing several writes them all), or — folded
into, or drawn through, another section — a place in that section's row
("Color · Interval line color legend"); and a swatch
subsection. It hovers like any categorical section: an entry of
Intervals lights that interval and fades the others; a real variable's
entry lights its rows' interval marks as it lights their points. The Interval line's thickness is one
more of its members (see "Thickness legends", below): each swatch's line
draws at its level's thickness (`IntervalSwatch.lineWidth`) — through
Color's swatches when the thickness varies by Color's variable, in a
section of its own when it varies by one no other section shows. A line
swatch ends as the marks' strokes do — the Interval panel's Line cap
under error bars and ticks (Square ends it flush), round otherwise
(`resolveIntervalLineCap`) — and, while the Interval line's "Fill dash
gaps" is on, a dashed swatch (a line, or a body's outline) draws over
its gap color as the marks do (`IntervalSwatch` `cap` / `line.gap`).
The other parts' "Vary by"s — the Violin / box parts among them — are
the part legends' (below).

**Thickness legends.** A thickness varying by a variable is an encoding
too, so it decodes in the legend (`lib/thicknessLegend.ts`): every
stroke the Size menu offers a "Vary by" for — the marks' own outline
(Point, Bar, Slice, Cell, Region, Node or Circle outline, by a variable
or by "Interval ends"), line segments, the connecting Line (by its
variable, or — a chart saved before `connection.thicknessField` — by
the Connection variable its `thicknessByValue` is keyed by), and the
Interval line (by a variable or "Intervals", as a member of the
intervals' legend above). Stems, the density curve, the violin / box,
the regression line and a dot map's regions take one thickness, so they
draw none.
- **When it counts** (`thicknessVaries`): once two of the variable's
  levels draw at different thicknesses AND some level draws at a
  thickness other than its untouched one. A level's thickness is what
  its marks draw — its own, else the single thickness (0 included: that
  level draws no stroke); its untouched one is the single thickness, or
  under "Intervals" the thick error bar's 2.5 ×. So one thickness, a
  "Vary by" just picked (every level seeded at the single value), every
  level edited to the same value, or error bars varied by Intervals and
  never edited add nothing — the rule the pattern and dash legends
  follow ("counts once some level draws one").
- **Combined, not duplicated**: on the variable of a section whose
  swatches draw the marks — a Color / Outline color / Saturation /
  Brightness / Pattern / Opacity section, or a Shape section — the
  thickness folds into its swatches and no section is added: each glyph
  or rectangle outlined at its level's outline thickness, the line drawn
  across each swatch at its level's thickness (the line-chart dash
  route, in its dash, with the point glyph where points are drawn), the
  segment swatch at its level's thickness, the Interval line through the
  glyph at its own (`CombinedSection.thickness` /
  `intervalLineWidths`). So a line chart whose Color, Pattern and line
  thickness all vary by `region` keeps one `region` section. "Combine
  legends with same variables" off, a title of its own on the thickness
  legend, or a variable no such section shows (a Size or Length legend
  cannot carry it) gives it a section of its own, placed right after the
  section on its variable, else after the rest — unless a part legend
  on the variable already draws the stroke (the Line's color, the
  Outline's opacity: "Part legends", below), whose swatches then take
  each level's thickness too — one per variable while legends combine,
  however many strokes vary by it (two strokes given distinct titles
  split it, one per title), one per stroke with the toggle off, titled
  by the variable ("Interval ends" for the derived one), its entries the
  levels in the order the Size section lists them (flipped with every
  other list on stacked vertical bars).
- **Swatches**: a line sample for the Line (in its dash), the segment
  for Segment, the marks' glyph (on a chart of glyphs) or a rectangle
  (bars, slices, cells, regions, nodes) outlined for an outline — a line
  through an outlined glyph when both vary by the variable — each the
  starting value of the section's swatch shape, which the user can change
  like any legend's (below). A part with one color draws in it; one whose
  color varies by another variable draws in the NEUTRAL color — a color
  there would claim a meaning it doesn't have. The neutral color is the
  one every legend with no color encoding draws in, by what it paints: a
  FILL takes the swatch color a Size, Length, Angle or Opacity legend's
  swatches take (the theme's `legendSwatchColor`, #e0e0e0 on the stock
  light theme); a STROKE — a line, a segment, an outline — takes the
  dark stroke the Shape legend's glyph outlines take (the theme's
  `legendNeutralStroke`, Settings → Themes → Legend → Swatch color →
  Stroke; empty = #1f2937, and the System (Dark) theme sets its
  near-white ink), so a thin line still shows on a light legend and a
  dark one. One theme setting governs every legend stroke with no color
  encoding (`resolveLegendNeutralStroke`). The section's swatch
  subsection offers the shared **Swatch color** row
  (`auxLegendSwatchColor`), which overrides fills and strokes alike;
  empty, it shows its default as the placeholder — the dark stroke when
  the section paints only strokes neutral, else the swatch color — and
  its dot lights only once a color is set. An interval section's line
  likewise, when the Interval line's color varies by another variable
  than the section's. An outline is centered on the
  glyph's or rectangle's edge, as on the marks, and the glyphs of a
  section grow alike (`outlineSwatchRadius`) so the fill shows inside
  the thickest. Every level draws at its TRUE thickness, however thick —
  no cap, no scaling: the row grows to fit the stroke (a thick line, or
  segment, stays at least 16–20 px longer than it is thick so it still
  reads as a line), the rows reserve the widest swatch so the labels
  line up, a horizontal legend's single row grows wider, and the
  legend's width estimate budgets for it.
- **Like any section**: each stroke has a "Legends shown" toggle named
  for the chart's stroke — **Point outline thickness** (Bar outline …),
  **Segment thickness**, **Line thickness**, **Interval line
  thickness** — stored in the same `hidden` map (`thickness:outline`,
  `thickness:segment`, `thickness:line`, `thickness:intervalLine`), so
  hiding one is a saved choice like any other. A section of its own has a legend-title
  row and a "Titles shown" box; one folded in is titled by its host and
  named in its row ("Color · Line thickness legend"). Hovering an entry
  lights the marks with that level (points, lines,
  segments, interval marks and ends; a bar segment or a slice by its
  first row, the row its outline reads) and fades the rest. Horizontal
  orientation lays it in one row, and exports draw it like every
  section.

This is a deliberate change to saved charts: one that already varied a
thickness by a variable, with levels that differ, gains the legend on
load. Nothing is stored for it; "Legends shown" hides it.

**Part legends.** Every other "Vary by" a part takes decodes in the
legend too (`lib/partLegend.ts`): the Color, Opacity, Saturation and
Brightness items of the Line (a line chart's, a combo's, a radar's
outline; an area chart's Line through Saturation / Brightness), Polygon
fill, Point fill and Point outline (an area chart's, a combo's, a bubble
map's), Stem, Regression line, Confidence interval, Violin / box fill
and outline, the density curve's fill and outline (their shading), the
Rug (its opacity and shading — its color is the Rug legend) and the
marks' own Outline (its opacity and shading, by a variable or "Interval
ends"; its color is the Outline color legend); the Violin / box fill's
own pattern "Vary by" (Pattern menu); and the data labels' text color —
the label layer's Color and a multi-variable label's (or a split
variable's) own color. The intervals' parts stay the intervals' legend.
- **What counts**: an explicit pick only — the visual's STORED item names
  a variable. An untouched part draws one color or follows Color (a
  violin / box, a polygon, a confidence band in the fill palette, points
  in their line's color, a regression line in its group's), which the
  Color legend decodes, so an untouched chart gains nothing. So is a
  color item that varies by Color's own variable in Color's own colors —
  what a line chart stores for its Line when Color is mapped, and labels
  on Color's variable in any palette at Color's palette POSITIONS (the
  default text palette): it follows Color and adds nothing, whatever the
  combine toggle or Color's own "Legends shown" box says. One untouched
  part does count: a bar + line combo's **Point fill** on Auto takes its
  line's color, so wherever the Line's color draws a legend the points
  join it on the Line's variable — each swatch is the line with its point
  on it, in the line's color, exactly what a Point fill picked to vary by
  that variable draws. It answers to the Point fill's own "Legends shown"
  box; a Point fill given one color of its own follows nothing and stays
  out. So does an **area chart's Line**: its layers' edges take each
  level's color as the layers draw them — a Line item where one is kept
  (a line chart stores one when Color is mapped, and it survives a switch
  to an area chart), else the Color menu's Line palette and per-level
  picks (`areaLineColorAt`). It is a member on that item's variable, or
  Color's — dropped, like any color that follows Color, while each edge is
  its layer's color. On Color's variable it is the BORDER of the Area fill
  swatches (`partComposes`, `PartLooks.outline` with `edge`): an area
  swatch outlined by its line, not a line across a glyph. So that section
  offers every swatch shape, the rectangle included — picking one apart
  from the points' glyph tells area from point — and no swatch outline
  color (the Line's color is the border; `SwatchContext.areaEdge`). Its
  **Outline thickness** row is the border's width and starts at the
  line's own thickness (Size → Line, `partLineWidth`, via
  `sectionOutlineWidthAuto`), so the row and the legend both say what the
  chart draws; a value typed there draws as typed (0 = no border). A
  line thickness varying by the section's variable (Size → Line → Vary
  by) draws each border at its level's width instead, and the row goes
  (`areaEdge` on `CombinedGroupLegend`, whether or not the Line's color
  is drawn there); on another variable the border starts at the line's
  base thickness and the thickness keeps its own legend.
  The old "ring the swatch in the line color" border goes wherever the
  Line is drawn there or a Line item is kept (it read only the palette).
  The area chart's **points** are decoded on a point: their Point fill
  (on Auto it takes the line's color) and their **Point outline** color —
  the Outline color "Vary by", which on an area chart rings the points
  and nothing else (`outlineRingsPoints`), so it draws no Outline color
  section of its own, never rings the area's swatches, and has no
  "Outline color" row under "Legends shown" (its row is "Point outline
  color").
- **One legend per variable on an area chart or a filled radar**
  (combining on; `drawsLayers` in `lib/markParts.ts`): everything that
  varies by one variable is ONE section: the layers' fill (Color, or a
  filled radar's Polygon fill,
  Pattern, Opacity, Saturation, Brightness), the Line, the points' fill
  and ring, and Shape and Size on it (`CombinedSection.layer`). Its
  "Legends shown" row names each part ("Color · Shape · Point fill
  color"), and each part keeps its own toggle. Each entry draws the
  level as the chart does: the patch (the swatch shape: the theme's, the
  rectangle out of the box, or the one picked) at the swatch's opacity
  (a filled radar's keeps its polygon pattern); its edge in the Line's
  color, opacity, dash and thickness, only where the Line differs by
  level (by default it follows Color); and, while points are drawn and
  only where they differ by level, the point centered on it in its fill,
  ring, glyph and size (the `ComposedSwatch` layer route,
  `WithLayerLooks`). A single-color point fill or one Line color leaves
  the point or the edge out; with no edge, the patch takes the ordinary
  swatch outline rows. The swatch box
  grows to fit a sized or ringed point, and the legend box reserves it.
  A part switched off draws its default: the edge in the layer's color,
  the point in the Line's color, the ring in the marks' outline color.
  The point stays at the chart's radius, and Swatch size scales the
  patch. Its Swatch entry sets the patch only (shape, size, color where
  nothing encodes the fill, the edge's thickness), with no Outline color
  row: the edge is the Line's. With points off, Shape, Size, Point fill
  and Point outline draw nothing on the chart, so they draw no legend and
  have no "Legends shown" row. Parts on another variable keep legends of
  their own, as does everything with combining off. Not drawn in the
  swatch yet: the points' own fill pattern (Pattern → Point fill).
- **When it shows**: once two of its levels draw differently — two
  different resolved colors (rules and per-value picks included),
  opacities, saturation or brightness levels, or patterns; a number's or
  a date's at two of its legend breaks. Levels all picked alike, or a
  flat range, add nothing — the thickness legend's rule. A pattern counts
  once some level has a pick (a level with none draws plain).
- **Combined, not duplicated**: on the variable of a section that shows
  the same thing (a Line opacity equal to the Opacity legend's, say) it
  folds away. One that differs is drawn THROUGH that section's swatches
  where the part is drawn through the mark — the Line of a line chart or
  a combo across each swatch in its level's color and opacity (the dash
  route, with the point glyph where points are drawn), the marks' Outline
  around each glyph or rectangle in its level's outline color, opacity
  and shading (`CombinedSection.parts`) — as the Outline color and the
  Interval line compose. A **Shape** section with no Color in it draws
  the points themselves, so the points on a combo's or an area chart's
  lines draw through it too: their Point fill fills each level's glyph
  (a per-level Shape fill pick still wins) and the Line they sit on runs
  across it — one section decodes the shapes, the line and the points
  (a lone Shape section takes them by turning combined, Shape alone, in
  its place). Any other part (a body, a point on another part,
  an overlay, the labels) keeps a section of its own, right after the
  section on its variable, else after the rest: one per variable,
  whatever parts and menus vary by it. "Combine legends with same
  variables" off, or a title of its own, keeps it apart.
- **Swatches**, drawn as the part looks through the same slots the layers
  paint with: a line sample for the Line, a Stem, the Regression line and
  the density curve's outline (in the part's dash and thickness while one
  for every mark, or each level's when its thickness varies by the
  variable too); a body for Polygon fill, Confidence interval, the Violin
  / box fill and the density fill (its pattern tiled over it), outlined
  for the Violin / box outline; a point glyph for the point fills, its
  ring for their outlines and for a chart of glyphs' Outline, a rectangle
  outlined for bars, slices, cells and regions; a tick for the Rug;
  "Aa" in each level's color for the data labels. Opacity, saturation and
  brightness apply as on the marks. A part's color says something only
  while it is one color or varies by the section's variable
  (`partColorSource`); otherwise it draws in the neutral color, as
  thickness swatches do (the swatch color for a fill, the dark legend
  stroke for a line, a tick or an outline — `PART_STROKE_FORMS`; its
  **Swatch color** row changes both). Each form is the
  starting value of the section's swatch shape, which the user can
  change like any legend's (below). On a number or a date a lone color draws as Color's does (the
  gradient bar, or stepped swatches in the "swatches" style); a lone
  opacity, saturation or brightness as that menu's legend does (stepped
  swatches, or its ramp bar); several draw stepped swatches at the
  breaks.
- **Like any section**: each part's "Vary by" has a "Legends shown"
  toggle named for the chart's part and what varies — **Line color**,
  **Line opacity**, **Point outline brightness**, **Violin / box fill
  pattern**, **Data label color** — stored in the same `hidden` map, one
  key per "Vary by" (see "One key per Vary by" below); offered whether or
  not it is combined — a member that folds into another legend keeps its
  toggle, as a Color and a Shape legend on one variable each keep theirs
  while drawn as one (only a color that merely follows Color, the
  untouched default, has none). A section of its own has a legend-title
  row and a "Titles shown" box; one folded into or drawn through another
  is titled by its host and named in its row ("Color · Line color
  legend"). Combined, the parts on one variable are one section (two
  given distinct titles split it); "Combine legends with same variables"
  off, each part is a section of its own. Hovering an entry lights the marks drawn with that
  level and fades the rest: points, stems and labels by their row; a
  line, a radar polygon and an area layer by the row its parts resolve
  off; a regression fit and a violin / box by their group's first row
  (their colors' row), so a fit or a body lights by its group and by any
  variable its parts vary by. The Rug and density-curve parts, like their
  color legends, light nothing. Horizontal orientation lays each section
  in one row, and exports draw them like every section.

This is a deliberate change to saved charts: one that already varied a
part's color, opacity, saturation, brightness or pattern by a variable
(or its labels' color), with levels that differ, gains the legend on
load. Nothing is stored for it; "Legends shown" hides it.

**Mark legends in the sidebar.** The interval, thickness and part
legends (together the "mark" legends: their swatch draws one of the
chart's marks — `MarkSwatchChannel`) behave like every other legend in
the sidebar, following exactly how the channel legends do it
(`useLegendView` hands the sidebar the plan the Legend draws from):
- **Legends shown**: one toggle each, offered whether the legend is
  combined with another or not.
- **Combine legends with same variables** counts each of them like a
  channel on its variable (once per legend drawn uncombined), so the
  toggle is offered whenever one shares a variable with another legend —
  a Color legend, or another mark legend (the Interval fill and the
  Interval line on one variable).
- **Legend titles** (Labels panel) and **Titles shown**: a section of
  its own is a row of its own; one folded into or drawn through another
  section joins that section's row, named with it ("Color · Line
  thickness legend"), and the row's edits fan out to every legend it
  names — which is what keeps them combined, as for channels sharing a
  variable (`sectionLegendKeys`).
- **Swatches**: a section of its own gets its own sub-heading under
  Swatch ("Line thickness", "Interval fill · Interval line", "Data
  labels color"), keyed by its lead key and stored in the
  same per-legend maps as any legend (`swatchShapes` / `swatchSizes` /
  `swatchColors` / `swatchOutlineColors` / `swatchOutlineWidths`), so it
  takes the same Swatch rows as any legend (see "Swatch" below; rules in
  `legendSwatchControls`). One folded into or drawn through another
  section is named in that section's sub-heading ("Color · Line
  thickness"), whose rows then follow what it draws there: a line drawn
  through the glyph takes the line-chart rule (a glyph or a line, no
  rectangle); the marks' outline thickness IS the outline (no Outline
  rows — a Shape glyph keeps its Outline color); the Outline's look owns
  the outline color; a segment is the whole swatch (no shape, size or
  outline rows).

A mark legend's swatch shape STARTS by the rule every legend follows
("Starting form", under Swatch below): a line for a line, a segment, an
Interval line or a rug's tick (the line with its point where points sit
on it); the marks' glyph for a point, a point's outline, or the outline
of a chart of glyphs; the theme's swatch shape for a body (an interval's,
a polygon, a band, a violin / box) or another mark's outline (bars,
slices, cells), which is the rectangle out of the box; "Aa" for the data
labels' color. The picker marks that form "(as the mark)" or "(theme
default)", and a reset to it clears the setting. "Aa" (Text) is a swatch
shape of its own, offered only to the data labels' color legend. Picking
another form redraws every level in it (`reshapeMarkSwatch`): the level's
fill fills the shape and its stroke draws it — a line in the stroke's
color, dash and width; a rectangle or glyph outlined in it (hollow when
the mark has no fill); "Aa" in the fill's color. So a THICKNESS shows as
the line's width, or as the width of the outline around a rectangle or a
glyph (a square per level, outlined at that level's thickness); a line
running through a glyph stays across whatever shape is picked. Swatch
size scales every form (5 = the historical look). The outline rows show
only where no member is itself a stroke (an interval fill, a point fill,
a body; not for "Aa"), starting at no outline whatever the theme's
swatch outline (`sectionOutlineWidthAuto`). The **Swatch color** row (the
legend's own `swatchColors` entry) shows where the section paints the
neutral color (`sectionNeutralPaints`), empty until the user picks, over
a placeholder of what it draws (the dark legend stroke where only
strokes paint neutral, else the swatch color). Nothing is stored until
the user picks; no migration.

**Draw order** ("Draw order" → by a variable) has no legend: it decides
which marks sit on top, not how any mark looks, so there is nothing for
a reader to decode — every level draws exactly as it would otherwise.

**Hover to highlight.** Hovering a categorical legend entry publishes
`{ field, value }` to `hoveredLegendEntryAtom`; the plot renderers read
it through `useLegendHighlight` and repaint the matching marks, while
the other entries in the legend fade in step with the marks so the
legend and chart read as one gesture. What "highlight" means is the
Hover subsection's business (§10's tooltip config, shared with direct
mark hover): non-matching marks fade by default (`hoverFade`, dropping
to ~15% opacity), and matched marks can additionally be recolored
(`hoverRecolor`) or outlined (`hoverOutline`), both opt-in. Recolor
color, Outline color, Outline thickness and Fade amount each show a reset
link back to their default while changed. The whole
behavior is gated on the "Show hover" master toggle AND its
legend-highlight sub-option (`hoverEnabled` + `legendHighlight`, both
default on): with either off, entries never publish a hovered value
and the plots stay un-dimmed. Wired up in Scatter, Bar, Area, Pie,
Radar, the hierarchy layouts, the geographic renderers, and the flow
diagrams.

On the MAPS the marks match by row value exactly as elsewhere: a
choropleth's regions, a bubble map's bubbles plus its region
choropleth basemap, and a dot map's dots. Two map-specific rules: a
region drawn in the no-data paint — absent from the dataset, or a
matched row whose measure is blank — belongs to no category, so it
fades with the rest and NEVER lights up, even when its row carries the
hovered value; and the purely geographic backdrops (the dot map's
plain basemap, the world-countries backdrop) are context rather than
marks, so they don't dim at all. Quantitative color legends are
gradients, which publish no entries, so a measure-colored map only
responds to hover through its categorical channels.

On the FLOW diagrams the legend is the node union, so a hovered entry
names a NODE: that node's arc / rect takes the usual emphasis, and
every flow TOUCHING it — as source OR target — stays fully visible
while unrelated nodes and flows fade. Links keep their own paint (they
take their source node's color, and repainting a wide translucent flow
in the highlight color would swamp the node it belongs to), so recolor
/ outline apply to the node marks only.

Direct mark hover publishes the same way on both families: hovering a
map mark highlights its category when a CATEGORICAL color is mapped
(that is exactly when the legend has entries to correspond with), and
hovering a flow node — or a link, which reports its source node —
highlights that node's series.

Per-channel visibility lives in the "Legends shown" toggles (a combined
legend's parts inside its row; see "Legends shown" above). A channel has
a toggle when the chart draws a legend for it, from a field OR a derived
source (histogram Count/Density, the tree modes' Top-level group /
Nesting depth on Fill color, Opacity, Saturation, Brightness or
Pattern). Every
such legend defaults to shown, EXCEPT the Size (area) legend in
the flow and hierarchy modes (sankey, chord, packed circles, treemap,
sunburst): there the size encoding IS the diagram's geometry, so the
Size legend starts unchecked. The toggle remains — re-checking it
brings the legend back, and that explicit choice persists with the
visual (mode defs declare this via `legend.areaHiddenByDefault`,
resolved through `resolveLegendHidden` in `lib/labelsConfig.ts`).

Legend column width is dynamic — sized to the longest stringified
value, capped at 360px. Below that cap, labels fit without ellipsis;
above it, they truncate. With Horizontal entries the column is sized to
its longest ROW: every entry's swatch, the gap and its label (measured
at the entry font), one entry per level — so a side legend's rows sit
in one line inside it rather than running past its edge.

In line-chart context (combined legend with pattern in the section),
swatches include both the shape pattern and a dash line passing
through the shape — same as the rendered visual.

**Legend text** subsection: a per-visual font for the ENTRY labels (the
text beside each swatch) — Family, Color, Size, Weight, and the italic /
underline Style toggles, via the same font editor the Labels panel's
title rows use, plus an **Align** row above it. Every field is sparse:
blank follows the theme's "Legend text" defaults (`baseFont.text.legend*`,
themselves falling back to the shared body-text font), and each control
names or previews what it inherits — the family and weight dropdowns in
their leading "(…)" entry, Size as the placeholder, Color in the swatch.
This is the per-visual layer on top of the theme; the section TITLES above
the entries are styled separately, in the Labels panel's "Legend titles".
While legends are formatted separately, the subsection holds one
sub-heading per legend with these controls for that legend's labels
(see "Format legends separately").
The subsection's first item is a right-aligned **Edit legend titles →**
text link that jumps there: it opens the Titles section and its Legend
titles subsection and scrolls it into view (if that subsection isn't
rendered, it opens Titles and scrolls to the section). The jump state is
transient, never saved.

**Align** positions each label within the entry column, which is as wide
as the longest entry in the section (or the fixed Legend width, when one
is set) — so with equal-length labels there is nothing to move. Left is
the historical layout, where the label hugs its swatch, and picking it
clears the setting rather than storing it. Center / right make each
label's cell grow to fill the rest of its row first
(`.vc-legend-text-align`), so the alignment has somewhere to work; the
gradient bar's break labels are NOT affected — they keep their own
**Align break labels** row, directly below Align in the same Legend
text subsection (shown only while a quantitative hue legend is visible
and its style is "Show gradient bar").

The "Gradient legend style" toggle (quantitative hue only) switches
between a gradient bar and sampled swatches; both honor the legend's
orientation setting (horizontal swatches lay out in one no-wrap row).

When "Show gradient bar" is selected, the subsection grows bar-styling
controls with no headers — the bar rows, the border rows, then the tick
rows. The border and tick rows are each one row while their thickness /
length is 0 and sit with the rows above; set, each is a group under a
hairline:

- **Bar length** (px, clear-to-auto) — the bar's height when the
  legend is stacked, its width when horizontal. Auto keeps the
  historical sizing (8rem minimum height vertical; full legend width
  horizontal).
- **Bar thickness** (px, default 12) — the bar's width when stacked,
  its height when horizontal; the cross-axis of Bar length.
- **Corner radius** (px, default 2) — 0 gives square corners.
- **Border thickness** (px, default 0 = no border) — above 0 draws a
  solid stroke around the bar, outside the gradient (the bar grows by
  the border; the ramp's 0% / 100% ends, and the ticks / labels keyed
  to them, don't move). **Border color** (default the same neutral
  stone gray as ticks) appears only once the border is on.
- **Tick length** (px, default 0 = no ticks) — above 0 draws a tick
  mark at each break stop, extending outward from the bar toward its
  labels (below a horizontal bar, right of a vertical one). **Tick
  thickness** (default 1px) and **Tick color** (default a neutral
  stone gray) appear only once ticks are on.

Quantitative legend break labels take the shared **Label format**
preset dropdown + custom d3-format spec (Literal prints each break
as-is, `literal%` as-is plus "%" — see the axis Tick label format for
the text-around-the-value forms). **Auto** (empty spec) follows the break set: when every break
is a whole number (0 / 50 / 100, or a user-typed 1, 2, 3) labels print
as whole numbers with no trailing ".00"; once any break carries a
fraction every label prints two decimals so the column stays aligned
(0.00 / 0.50 / 1.00). Temporal breaks print as locale dates.

The Legend text subsection additionally offers **Align break
labels** (left / center / right, via the shared AlignmentControl),
directly below Align, whenever a gradient bar is active: under a horizontal bar each break
label anchors its left edge / center / right edge at its stop; beside
a vertical bar the labels align within the label column. The default
(unset) is the historical look — centered under a horizontal bar,
left beside a vertical one.

**Swatch** subsection: the last in the Legend panel (after Label format
and Gradient legend style). Its rule: **a swatch is a small copy of what
the chart draws for that level.** Each part of a swatch (its form, size,
swatch color, outline thickness and outline color) is either ENCODED (it
differs from level to level, because that difference is the meaning) or
FREE (the same for every level). Swatch offers only the free parts, and
a stored value for an encoded part is ignored: a Shape legend has no
shape picker, a legend whose outline color varies has no Outline color
row. A row shows only while its effect does: Outline color only while
Outline thickness is above 0, no outline rows while the swatch is a line
or "Aa", and a row only where that legend's drawing honors it. Every row
that shows changes the drawn legend. The swatch contract test
(`components/viz/legend/legendSwatchContract.smoke.test.tsx`) checks all
of this across chart types and variable combinations; add a chart there
whenever a legend learns a new way to draw.

**Entries.** One per DRAWN legend that has discrete swatches and at least
one free part, read from the plan the legend draws from
(`legendSections`), never worked out separately. They come in the legends'
order (the "Legends shown" rows, arrows included), named as those rows
are ("Color", "Color · Pattern", "Size · Shape", "Point fill color ·
Shape", "Line thickness"), each a collapsible sub-heading, the way
Position and arrangement and Box list each legend while legends are
formatted separately. With only one, Swatch opens straight onto its
rows, with no sub-heading. Swatch's dot lights when any entry's does. A
gradient bar has no entry.

**One resolver.** `resolveSectionSwatch` (`lib/legendSwatch.ts`) settles
every part of one drawn legend: what it draws, its default, whether a
value is stored, and whether the panel offers it. The Legend draws from
it, the legend box's width estimate measures from it (the planner's
`swatchOf` lookup), and the panel's rows read it, so none of them can
disagree.

**Storage.** Each legend keeps its own settings, keyed by its lead key
(`sectionSwatchKey`), in `swatchShapes`, `swatchSizes`, `swatchColors`,
`swatchOutlineColors` and `swatchOutlineWidths`. Every legend has its
own Swatch color (there is no longer one color shared by the Size,
Length, Angle and Opacity legends). A value is stored only when it
differs from the default; a reset drops it, or stores `null` ("the
default") where an older field would otherwise show through. Fields from
before per-legend settings are read only as fallbacks, so saved charts
keep their look with no migration, and the panel never writes them:
`hueLegendSwatchShape` / `hueLegendSwatchSize` (the Color legend's), the
shared `auxLegendSwatchColor` / `auxLegendSwatchShape` /
`auxLegendSwatchStroke` / `auxLegendSwatchStrokeWidth` (the shared color
also starts every legend that used it), `shapeLegendFillColor` /
`shapeLegendStrokeColor` / `shapeLegendStrokeWidth` (the Shape glyphs'),
the global `swatchOutlineColor` / `swatchOutlineWidth`, and
`swatchSizes.shape` (the glyph size of a legend Shape joins but doesn't
lead).

**Starting form.** Until a chart stores a Swatch shape of its own, every
legend's swatch (variable and part legends alike) starts as a copy of
how the chart's mark draws its level (`chartMarkOf`, resolved in
`lib/legendSwatch.ts`), keeping ONLY the parts that differ from level to
level (`lib/legendDiffers.ts`). A part drawn the same for every level is
left out: a dumbbell's one-color connector, a lollipop's one-color stem,
a single-color point.
- the mark is a LINE (a line chart's or an unfilled radar's line, a Line
  part, a stem, a regression line, a density curve's outline, segments, a
  rug tick, the Interval line): a line at the chart's own line thickness
  (each level's, where the thickness varies by the legend's variable).
  On a line chart the line joins the swatch only where it differs by the
  legend's variable (its color, thickness, dash or shading; the quick
  start stores a Line following Color), drawn through the point glyph
  where the points differ too; lines in one color leave the dot alone. A
  thickness legend is the line alone ("Line segment (as the mark)");
- the mark is a POINT with a defined shape (a scatter's points, radar or
  combo points, a dot map's dots): the marks' glyph;
- anything else (bars, area patches, cells, slices, map regions, filled
  polygons, bodies, hexbins, ribbons, packed circles): the theme's swatch
  shape (Settings → Themes → Legend → "Legend swatches"), the rectangle
  out of the box. The theme's shape is this fallback only.
The picker's default chip always names the form actually drawn.
Encoded forms stay encoded (Shape's glyphs, segments), and the data
labels' color legend keeps "Aa". So, out of the box, a scatter's Color
legend shows dots, a line chart's a line with its point, and a bar
chart's rectangles. Charts saved before this rule keep the one they were
made under: visuals content version 20 (`pinLegacySwatchStartInVisual`,
and the legend draft's version 5) stamps `legendConfig.swatchStart:
"theme"` on every existing visual, and older library bundles and stock
example seeds are stamped on import when exported before
`SWATCH_START_AS_MARK_AT`. Under the old rule, variable legends start
from the theme's shape on every chart. The flag is internal: no control
shows it, and template diffs ignore it. New visuals, including ones made
through `lib/chartSpec.ts`, carry none.

**Rows**, in order:
- **Swatch shape**: the glyph picker (rectangle / line segment / the
  shape palette, "Aa" for the data labels' color). Its default is the
  legend's starting form (below), marked "(as the mark)" when it is the
  mark's line or glyph and "(theme default)" when it is the theme's swatch
  shape. Glyph legends (Size or Angle folded in) take glyphs only;
  picking the default clears the setting.
- **Swatch size** (px, radius-like; the theme's default, 5 out of the
  box): the symbol radius for a glyph, and it scales the default
  rectangle (pattern-filled ones too), so it is live for every form.
- **Swatch color**: where the swatch has no color encoding to draw in (a
  Size, Length, Angle, Opacity, Saturation or Brightness legend with no
  Color; the Shape legend's glyphs; a mark legend's neutral color; a line
  chart's dash line through Pattern tiles). Empty follows the legend's
  default, shown as its placeholder: the theme's legend-swatch color, the
  Shape legend's neutral gray, or the dark legend stroke where only
  strokes paint neutral.
- **Background / Pattern color**: where Pattern tiles fill the swatch
  and no Color does (per-level picks from the Pattern menu still win).
- **Outline thickness**: width is the switch (0 draws none, no separate
  toggle). The default is the theme's (0 out of the box) for color
  swatches, 1 px for Shape and Size glyphs, the Line's thickness where
  an area chart's Line borders the swatches, and none for a mark legend.
- **Outline color**: shows once the thickness is above 0. Empty follows
  the default: the theme's legend-swatch outline color when it has one,
  else the marks' outline color (Color → Outline, falling back to
  `#cccccc`); a Shape legend on its own outlines its glyphs in the dark
  legend stroke, and Size glyphs and Opacity / Saturation / Brightness
  swatches take the theme's swatch stroke. The area / radar split outline (line-color
  borders) wins over it per swatch.
- **Swatches**: a quantitative legend drawn as swatches keeps its swatch
  count and breaks here (Label format keeps only the number format for
  it). The Size legend draws at least 3.

For **left-aligned** legend section titles, the title text indents to
line up with the LABEL text below (past the swatch + gap), not the
swatch's left edge.

---

## 9. Data labels

(Behavior described in §6.5; the panel covers value field mapping,
formatting (decimals, currency / percent / scientific), color, size,
and all the position / alignment / filter controls listed there.)

---

## 10. Tooltips

A "Show tooltips" checkbox turns them on / off. The "Fields shown"
group (a standard group header under a divider) contains a checkbox for
**every variable in the dataset** so the user can decide what goes in
the tooltip — both mapped fields AND unmapped fields are eligible.
For aggregating chart types (bars / areas / pies / tile), the tooltip
shows the aggregated value for mapped fields when those rows are
checked. Plus, there's a custom-HTML escape hatch with template
syntax for users who want to write their own tooltip body, and a CSS
textarea for styling the container. Both textareas are visible only
while "Use custom HTML template" is checked, and neither the template
nor the CSS applies while it's unchecked (contents are retained,
inert). Enabling the toggle seeds empty HTML/CSS textareas with the
default template and a CSS block that spells out the tooltip box as
the Box controls (below) currently have it, so the user edits from a
working starting point and switching the template on changes nothing
visible (boxes with existing content are left alone); a "reset" link
below each box — shown only when its content differs from that seed —
restores it.

**The template is formatting only.** A template is written by one
person and rendered for everyone who opens the chart, imports its
file, or views its published embed, so it is cleaned every time a
tooltip is drawn (`lib/tooltipSanitize.ts`), after the values are
filled in. Kept: text formatting (`b`, `strong`, `em`, `span`, `div`,
`p`, headings, `br`, `hr`, `code`, …), lists, tables, and `img` whose
source is pasted-in data (`data:image/…`); the attributes `class`,
`style`, `title`, table spans and picture sizes. Removed: scripts and
event handlers, links (the words stay), forms and inputs, frames,
embedded SVG / MathML, `<style>` blocks, pictures loaded from an
address, and any `style` attribute that uses `url()`, an @-rule or a
backslash escape. A line under the box says so. The Custom CSS box
styles the tooltip and may nest rules for what is inside it
(`.vc-tooltip-name { … }`); it is applied only when it can't reach
outside the tooltip or fetch anything — braces must match, and
@-rules, `url()`, `&` and backslashes are refused. CSS that fails is
not applied at all, and a line under the box says so. Both boxes are
stored exactly as typed; the cleaning happens at render.

**Text wraps.** A long value breaks across as many lines as it needs
inside the box; nothing is cut to "…". The variable name keeps its
line, the value wraps beside it.

**The Box group** (a standard group header under a divider, between
Fields shown and the custom-HTML toggle) styles the container every
tooltip renders in — the default field list and a custom template
alike: **Max width** (px — what the text wraps against), **Corner
radius** (px), **Outline color** and **Background color** (Auto
follows the light / dark UI: a white box with a light hairline, or
dark stone with a darker one; a set background also flips the text to
black or white, whichever reads on it), **Background opacity** (0–1;
the text stays opaque), and a drop shadow: **Shadow size** (px — the
blur; the shadow sits half that far below the box; 0 = none, which
hides the two below), **Shadow color**, **Shadow opacity** (0–1).
Every one of these starts from the theme (Settings → Themes →
Tooltips, §14; the built-in look is 240px, 6px, Auto / Auto, opaque,
and a 12px black shadow at 15%). A per-visual value is stored only
when it differs from the theme — typing the theme's own value clears
the override — and a reset link beside a pinned control drops it so a
later theme edit flows through again; any pinned control lights the
subsection's dot. The box properties live in the stylesheet and the
Custom CSS rule comes later in the cascade, so custom CSS still
overrides any of them per property, as before.

**Values inherit each variable's format.** The tooltip has no Format
controls of its own: every value prints with the format that variable
already carries elsewhere on the chart, so a tooltip never contradicts
the axis beside it. A variable can be formatted in more than one place
(a share at `.0%` on its axis and `.2%` in its data labels), so the
sources are ranked and the first one with a format wins: **an axis**
(x / y / r, the radar / pie angle axis, the chord ring axis), then a
**quantitative legend's** break-label format, then a **data label's**
per-variable format. Axes lead because they're the chart's own printed
reference for that variable. Last, an **interval variable drawn on an
axis** — a drawn From / To pair's variable (§3.3), on any interval chart
— takes the Format of the measure axis it is drawn along, whether or not
that axis has a variable of its own: range bars (`x` + a pair, Y
empty) print `low` and `high` in the Y axis's Format, as its ticks do.
Being last, it only fills in a variable with no format of its own (a
data label's per-variable format, or its dollar / percent cell hint,
keeps winning). A ± amount is not drawn on the axis — it is a distance —
so it is left out; its bounds print in the measure's format (below).
A variable formatted nowhere prints its
raw cell, as before. The whole format grammar applies — number and
time specs, `literal`, and the Before / After text around them (§5.1)
— including inside a custom HTML template, so `{{Sales}}` reads
"$1,235" too. The dollar / percent cell hints reach the tooltip on the
same read-time terms they reach the axis; nothing is written back to
any Format box.

**Violin / box parts show their own value.** Hovering a box or a
violin shows its category, then **Min**, **Lower whisker**, **Q1**,
**Median**, **Q3**, **Upper whisker**, **Max** and **N** — the same
statistics the data table lists for it (§10b). A "Mark mean" point
shows its category and **Mean**; an outlier ring its category and
**Outlier** (its value); a data point its full row, as anywhere. The
statistics are the value variable summarized, so they print with that
variable's format and appear while ITS "Fields shown" checkbox is on;
N follows the same checkbox but prints as a plain count. A custom HTML
template reaches them by name (`{{Median}}`).

**A ± interval shows its ends.** With a single Interval variable
(§3.2) a point's or a line's hover adds two rows after the row's own
fields, named from the data: **"<measure> low"** and **"<measure>
high"** ("score low", "score high" — the measure minus and plus the
variable, `intervalTooltipFields`), the names the data labels offer them
under (§6.5). Each is rounded to the decimal places its two inputs carry
(the more of the two), so 4.9 ± 0.6 reads 4.3 and 5.5, never
4.300000000000001 (`intervalBoundsForDisplay`; the marks are drawn at the
exact sums). They print in the MEASURE's format and appear
while the Interval variable's "Fields shown" checkbox is on, as the box
statistics follow theirs; a row with a blank end shows neither, and a
data set column already named so shows instead of the computed row. From /
To pairs add nothing: their variables are the row's own columns and
show like any other field (in the measure axis's Format, above). A ±
variable that no longer draws (its type changed, §3.3) adds no rows.
Hovering an interval mark shows its row.

**Line charts snap to the nearest point.** On a connection (line)
chart the user doesn't have to land on a marker: pointing anywhere
along a line shows the full-row tooltip for the point of THAT line
nearest the pointer, re-evaluated as the pointer travels. The search
is restricted to the hovered line's own points, so a point on a
neighboring line that happens to be geometrically closer never steals
the hover — the line under the pointer is the series the user is
reading. Hovering a marker directly still reports that marker.

**"Show tooltips only at points"** (a checkbox right under Show
tooltips, offered on line charts only — a scatter with a connection
field mapped) reins that snapping in. Connection → "Show points" can
thin a line's markers down to the first, the last, both ends, every
Nth, or none at all; without this option the hover still reports a
full row at places along the line where there is no point to read it
off. With it on, the full row is reserved for the stretches where a
point is actually DRAWN. Everywhere else the hover reports the line's
identity alone — its connection variable — and only if that variable
is one of the Fields shown; when it isn't, hovering bare line shows
nothing at all (not even a custom HTML template, which would
otherwise render with every placeholder empty). So on a line chart
drawn with first-and-last points: at either end the tooltip is the
full row, anywhere between them it's just the line's category. A line
chart with every point drawn is unaffected, and the option is off by
default, so saved visuals keep the old behavior.

---

## 10b. Data table

A **Data table** section in the sidebar, right after Caption, adds an
optional HTML `<table>` of the chart's data (under the figure, or in a
tab beside it). It is the
non-visual alternative to the chart — a screen reader reads a real table
with a caption and column headers — and lets sighted embed viewers read
exact values. The top toggle, **Show a data table**, is
off by default; every other control is hidden while it is off.
Below the toggle the controls sit in collapsible subsections: **Table
properties** (open by default — the list below up to Download link),
**Title**, **Header**, **Table text**, **Rows** and **Caption**.

- **Placement** — *Below the chart* renders the table always; *Behind a
  button* renders a **View data** / **Hide data** link at the bottom
  right of the figure that toggles it (a real `<button>` with
  `aria-expanded` and `aria-controls`; the table is not built until it
  is first opened). Where the chart fills its viewport (the editor's
  chart area, the embed) the figure shrinks by the link's slim row, so
  the link shows without scrolling; the opened table follows below.
  The link (and the tabs below) ends flush with the figure's
  farthest-right plot edge — where the x axis ends — not counting
  legends or labels; re-measured after every layout pass. With a fixed
  canvas size the link sits INSIDE the canvas, at its bottom right (the
  chart gives up the row's height), and the opened table shows in the
  box under the canvas;
  *In a tab* puts **Chart** / **Data** tabs at the bottom right of the
  figure, where the View data link sits — text
  links like View data, the selected one with a solid underline and the
  header weight, in the table's font and colors — starting on Chart. The Data tab COVERS
  the chart's box (the table scrolls inside it) rather than replacing
  it: the chart stays mounted and laid out underneath, hidden, so
  switching back never re-solves the layout and an embed keeps its
  size. In the editor the tabs sit at the bottom right of the whole
  chart viewport — or, with a fixed canvas size, inside the canvas, the
  Data tab filling the canvas (zoomed with it). The
  tabs follow the WAI-ARIA tabs pattern (arrow keys / Home / End move
  between them; the table is built when the Data tab is first opened);
  *For screen readers only* shows nothing on screen and takes no room:
  the table is in the page, off screen, right after the chart, so a
  screen reader reads it as the chart's text equivalent (in the editor,
  the embed and the published embed alike). Nothing in it takes keyboard
  focus, so it has no Show all / Download CSV links; a table cut at Max
  rows says "First N of M rows". The sidebar notes under the select that
  the table isn't shown.
- **Columns** — *Encoded variables only* (the default), *All
  variables*, or *Select variables*. Select variables shows a checkbox
  for every variable in the data set (the main table, after reshape and
  derived variables), in its order; the table shows the checked ones in
  that order. Switching to it starts with the columns the table showed
  a moment ago, so nothing changes until a box flips, and the last
  checked box can't be cleared. Picks are kept by name: a renamed or
  removed variable drops out (none left falls back to the encoded
  columns), and the picks survive switching to another mode and back.
  Encoded columns list the dimensions (categorical, ordinal
  and temporal variables) first, then the measures (quantitative), so a
  horizontal chart whose x is the value still reads "Category, …,
  Value". Within each group columns follow encoding order: x, y, r,
  length, angle, area, then the color / mark channels (hue, outline,
  saturation, brightness, opacity, shape, pattern, connection, the
  Interval row's variables — its single variable, or each pair's From
  and To in stored order — legacy text), facets last. A field mapped
  twice is listed once. With nothing
  mapped the table lists every column.
- **Max rows** — 10 by default; cleared = all rows. (Visuals saved
  before the default changed stored an empty box as the old default, so
  a one-time migration fills those with 10; clearing it now sticks.)
  When set, the
  first N rows show with
  a **Show all N rows** link; once expanded it reads **Show first N
  rows** and collapses back (one toggle in place, so keyboard focus
  stays on it). With no limit set the table still renders at most 1,000
  rows up front (same toggle), so a very large data set can't stall the
  page.
- **Download link** (on by default) — a **Download CSV** button under
  the table. The CSV carries the table's columns and EVERY row, with the
  raw (unformatted) cells, so it is machine-readable.
- **Title** — the line ABOVE the table. It is the HTML `<caption>`, so
  it also names the table for screen readers (and labels its scroll
  region). **Text** empty = "Data for <chart title>", falling back to
  the visual's name (the placeholder shows it). Then Family, Size (pt),
  Weight, Color and Alignment.
- **Header** — the header row's Family, Size (pt), Weight and Text
  color (empty family / size / text color follow the table text; weight is the
  theme's, semibold out of the box), Background, and a **Bottom line**
  under the row: Thickness (px, 2 by default; 0 = no line, and the
  color control hides) and Color (empty = the row border color).
- **Table text** — the cells: Family, Size (pt), Weight, Color; then
  **Format first column like other columns** (checked by default).
  Unchecked, a **First column** block appears with its own Family,
  Size, Weight and Color for the first column's body cells (the header
  row keeps the header's style); empty rows follow the table text.
  Then **Column alignment**: every column the table shows, by name (the
  aggregated tables' computed columns too — "sales (sum)", "Count"),
  each with the shared alignment picker. A column's header and body
  cells align together. Numbers and dates start at the theme's Numbers
  & dates alignment (right out of the box); every other column starts
  left. Picking a column's starting alignment stores nothing. Choices
  are keyed by the column's name, so a renamed variable starts over at
  its default. (Visuals that stored the old single number alignment
  keep it as their numbers & dates starting point.)
- **Rows** — Border color and **Striped rows** with a Stripe color.
- **Caption** — a paragraph BELOW the table (a source, a note), which
  the table is `aria-describedby`. **Text** is a multi-line box; empty =
  no caption, and its Family / Size / Weight / Color / Alignment stay
  hidden until it has text. Line breaks are kept. It sits above the
  table's own computed note and the Show all / Download CSV links.

Every styling control starts from the theme's **Data tables** defaults
(Settings → Themes, §12) and shows them as its placeholder: an empty
field follows the live theme, so a re-theme restyles the table with no
config write. Empty title, caption, header and first-column Family /
Size / Color (and title / caption / first-column Weight) follow this
visual's table text. Every control a visual sets against the theme
shows a **reset** link beside it (each font row, Alignment, header
Background, the Bottom line's Thickness and Color, the first-column
checkbox, each column's alignment, Border color, Striped rows, Stripe
color); it clears that one setting so it follows the theme again. A
visual still carrying the old single number alignment shows the reset
next to the "Numbers and dates start …" line.
Choosing the inherited value for Striped rows, any Weight or any
Alignment stores nothing. A theme that sets nothing gives the base
text font and weight, a semibold left-aligned title, a plain
left-aligned caption, an unfilled semibold header (text in the table's
color) over a 2px line, rules and stripes as soft tints of the text
color, and right-aligned numbers; the bundled System themes set more
than that (see §12 Data tables). The visuals v10 migration (a) clears
the Striped / right-alignment values older visuals stored as plain
backfilled values, so they follow the theme (an off / left / center
choice is kept), and turns their old header **Bold** flag into a
weight — on follows the theme's header weight, off pins 400 (what it
drew at) — and (b) moves the text
older visuals stored as `caption` — which was the line above the
table — and its styling to the title.

There are no position nudges: the table sits in page flow under the
chart, outside the layout solver and outside a fixed canvas size.

**What the rows are.** For chart types that draw one mark per data
row (scatter, lines, dumbbells, radar, maps) the table lists the rows
the marks are drawn from, after the reshape, the cell conversions and
derived variables (the view stage) — one table row per data row. Chart
types that AGGREGATE list the aggregated values the marks are drawn
at instead — one table row per mark, computed by the renderers' own
aggregation code (`lib/plottedData.ts`), so the table can't disagree
with the picture:

- **Bars** (stacked, grouped, mirrored, negative): the category, each
  color / pattern / opacity variable that splits the bar, and the
  measure summed — headed "sales (sum)" — or **Count** when the length
  variable is categorical. One row per bar segment. A mirrored bar shows
  its magnitude, as its labels do.
- **Histograms**: "score (bin)" — the bin's range in the binned axis's
  Format — and **Count** (**Share** in density mode); colored
  histograms add the color variable, one row per bin segment. An
  uncolored histogram lists every bin, empty ones included.
- **Areas**: the category, the layer variable(s) and the measure summed
  per point of each layer (the area renderer sums rows sharing a point,
  stacked or not).
- **Pies**: the pie's category (pies-x / pies-y), the wedge variable(s),
  the measure summed (or **Count**) and the wedge's **Share** of its pie.
- **Heatmap tiles**: x, y, **Count**, and the color variable's mean
  ("temp (mean)") or most common value.
- **Hexbins**: each hexagon's center in data units ("x (hexagon
  center)", "y (hexagon center)") and **Count**.
- **Box / violin**: per group, **Min**, **Lower whisker**, **Q1**,
  **Median**, **Q3**, **Upper whisker**, **Max** and **N** — the drawn
  whiskers are Tukey's (the furthest value within 1.5 × IQR).
- **Treemap / sunburst / packed circles**: one row per node — its path
  as **Level 1**, **Level 2**, … and its value summed over the leaves
  inside it (**Leaves** when no value variable is mapped).
- **Chord / sankey**: source, target and the value summed per link. The
  sankey lists only the links it draws (loops it has to drop are left
  out).

Facets split every aggregation per panel (the facet variables are the
last columns); bin edges and hexagon lattices come from all rows, as
on the default shared axes. Under an aggregated table a one-line note
says what a row is ("Values are sums per bar; the underlying data has
N rows."), in the table's own text color, a step smaller, and tied to
the table with `aria-describedby`. The **Columns** picker (encoded /
all / select variables) has nothing to choose there (an aggregate has
no other variables), so the sidebar replaces it with a one-line
explanation and its own **Columns** picker: **All columns** (the
default) or **Select columns**, which lists a checkbox per computed
column ("region", "sales (sum)", **Count**, …) — uncheck one to leave it
out of the table and its CSV. The last checked box can't be unchecked.
This choice is kept apart from the row table's picker, so switching
chart types changes neither. Unchecked columns are stored as a
hide-list by header (kept while on All columns, so switching back
restores them), so a column the chart starts
computing later (after a remap) shows until unchecked. A density curve (single variable) and a
regression line are curves COMPUTED from the rows, not lists of
values — those charts keep the row table, with a note saying so.

Column headers are the variables' current (renamed) names; an
aggregate column names its variable and aggregate. Cells print with the
same inherited format as the tooltip (§10: axis, then quantitative
legend, then data label); a variable formatted nowhere falls back to
its dollar / percent cell hint ("14%" rather than 0.14), then to its
raw cell. An aggregate column inherits its MEASURE's format; **Count**,
**N** and **Leaves** print as integers and **Share** as a percent when
nothing else applies. The CSV download carries the same rows as the
table (aggregated when the table is). Row order in an aggregated table
is the chart's own (categories, slices and bins as drawn, panels in the
facet order). In a row table, row order follows the
chart's level order where a shown column has one — a pinned order from
the Fields panel, or an ordinal variable's natural sort — in column
order; otherwise data order. Numeric (quantitative) columns align per
the setting; everything else aligns left.

**Where it renders.** (1) The editor canvas, under the figure inside the
chart's scroll region (with a fixed canvas size, under the white canvas
at its displayed width — the table is not part of the zoomed frame and
is never scaled). (2) The in-app `/embed/<visualId>` page: with a table
the page becomes a scrolling column, chart first (it fills what the
table leaves of the viewport, never below a readable floor), table
under it. In a split embed the table belongs to the **chart** part,
never the legend part. Without a table the embed page is unchanged.
(3) Published (static) embeds: the payload carries the whole saved
visual, so the table config travels with it; a visual published before
the table existed has no config, which reads as off.

**In image exports only on request.** By default an image export is the
chart alone at the requested size: the export preview (and the library's
thumbnail refresh) load the embed page with `table=off`. While the
visual has a table on, the Save image tab offers an **Include data table**
checkbox (off by default, not saved). Checked, the preview loads the
embed with `table=image`: the chart at the requested size and, under
it, the table as a static "Below the chart" block whatever its
placement — no View data link or tabs, no Show all / Download CSV links;
a table cut at Max rows (or the 1,000-row safety window) ends with
"First N of M rows". The embed posts the table's height to the modal,
which grows the preview by that much, so the image is the chart's size
plus the table's height (the size readout says "plus the data table";
a height drag still sizes the chart). The capture redraws the HTML
table as SVG the same DOM-walk way it redraws the HTML legend — boxes,
row stripes, rules and text from their live layout rects — so it reads
in PNG / JPEG / PDF and in the SVG download alike.

Saved per visual (`dataTableConfig`, `lib/dataTableConfig.ts`), covered
by undo. The field is optional: a visual saved before it existed loads
with the table off, so no storage version bump.

---

## 10c. Accessibility preview and check

Two header toggles, shown only on editor routes, side by side left of
Info tips (§10e) and Settings. Both are transient editor views: in memory only, never saved
with a visual, never in exports, thumbnails, the embed page or published
embeds.

**Black-and-white preview** (half-filled circle icon, title "Black-and-
white preview", `aria-pressed`; `blackAndWhiteModeAtom`). Puts a CSS
`filter: grayscale(1)` on the chart's scroll region, so the user can see
whether the color encoding still reads without hue. Display only — the
saved theme and the chart's colors are unchanged.

**Accessibility check** (figure icon, title "Accessibility check",
`aria-pressed`; `accessibilityCheckAtom`). While on, a card floats at the
top-right of the chart viewport (below the zoom pill when a fixed canvas
size shows one), over the figure but under the narrow-layout menu sheet
and every modal. It lists what about the RENDERED chart may be
inaccessible. While it has findings the header button carries a red count
badge (`aria-hidden`; the same count is in the card's screen-reader
heading).

- **Top row**, no visible title: the model name and Level radio on the
  left; Re-check and × on the right. It never wraps — the card grows past
  its 320px base width to fit it. The card is a region named
  "Accessibility check — N findings" by a screen-reader-only heading, and
  keyboard-focusable. The × button turns the check off. There is no
  minimize control.
- **Narrow layouts:** while the menu sheet is open the card and its
  highlights are hidden (not discarded) and come back when it closes.
- **Level** radio (`accessibilityCheckLevelAtom`, starts at the lower
  level each session): which of the contrast model's two levels text
  contrast is measured against — **AA / AAA** under WCAG 2, **Lc 60 /
  Lc 75** under APCA. The model's name sits beside the radio; the model
  itself is the Settings → Accessibility preference (below).
- **Findings**, grouped **Fails** → **Fails at AAA only** / **Fails at
  Lc 75 only** (stricter level only) → **Advisories**. Each is a button: the message says what is wrong and
  where, in short plain words (no measured values — the highlight and the
  fix carry the detail), medium weight with no closing period; the line under
  it says how to fix it, as a full sentence. Group headings are brand
  purple; each row's dot is red (Fail), amber (stricter level only) or
  light purple (Advisory). Hovering or focusing
  a row outlines its targets on the chart (brand dashed boxes drawn in a
  layer beside the chart, `aria-hidden`); clicking also scrolls the first
  target into view. Similar offenders are grouped into one row (e.g.
  "7 data labels are too low contrast against the bar or tile behind
  them") that outlines all of them; a single offender is quoted by its
  text.
- **Re-check** re-reads the chart now. It also re-checks on its own:
  any change inside the chart viewport restarts a 400ms quiet-period
  timer (the layout solver re-renders several times per edit; checking
  mid-pass would read a half-laid-out frame), as do editor-state changes,
  window resizes and webfont loads. Until the chart has laid out it says
  "Waiting for the chart to finish drawing…".
- **Empty state:** "No accessibility issues found at AA." (or AAA,
  Lc 60, Lc 75).

**Settings → Accessibility** (`/settings/accessibility`,
`AccessibilityPage`, between Fonts and Sharing in the rail): the check's
preferences, for this browser only — never saved with a visual, never
in exports or embeds. One so far: **Text contrast**, a radio for the
contrast model, **APCA (recommended)** — the default — or **WCAG 2**,
with a line under it spelling out the two levels the chosen model uses.
Stored device-locally as `vis-components:contrastAlgorithm`
(`contrastAlgorithmAtom`; an unknown stored value falls back to APCA)
and synced across open tabs, so an editor picks up a change made on the
settings page in another tab.

**Rules** (`lib/accessibilityCheck.ts`; the DOM is read by
`components/accessibility/collectAccessibilityDom.ts`, editor state by
`useAccessibilityState.ts`):

1. **Text contrast — Fail.** Every visible chart text: the plot SVG's
   text (tick labels, axis titles, chart title / subtitle, data labels,
   annotation text, caption, flow labels) and the HTML legend and facet
   titles. Foreground = the text's computed fill (or color) with its
   fill-opacity and every ancestor's opacity. Background = the painted
   shapes under the text's center, topmost first, found geometrically
   (`isPointInFill`, so `pointer-events: none` layers such as label
   backgrounds and annotation boxes count) and composited down to the
   first opaque layer or the chart / page background. A text stroke of
   1.5px or more is a halo and counts as the background. Measured with
   the contrast model chosen under Settings → Accessibility
   (`contrastAlgorithmAtom`); the two models are one table,
   `CONTRAST_MODELS`, so the rule is written once:
   - **APCA** (the default) — the 0.0.98G-4g base algorithm with the W3
     constants apca-w3 0.1.9 ships, implemented in `apcaContrast` from
     the published math (no dependency, no copied code; the tests pin
     the published reference values). Polarity-aware lightness contrast
     Lc, judged by magnitude. The lower level needs Lc 60 (Lc 45 for
     large text: ≥ 36px, or ≥ 24px bold — APCA's own "larger, heavier
     text" sizes), the guideline's minimum for content text; the
     stricter level adds the Lc 15 it suggests where readability
     matters: Lc 75 (Lc 60 large). APCA's font-size lookup table is NOT
     applied beyond that large-text cutoff — rule 5 covers size.
   - **WCAG 2** — the 2.x luminance ratio; AA needs 4.5:1 (3:1 for
     large text: ≥ 18pt, or ≥ 14pt bold), AAA 7:1 (4.5:1 large).
   Failing texts group by kind, background and level. At the stricter
   level text that passes the lower one is listed as "Fails at AAA
   only" / "Fails at Lc 75 only". Skipped: text over a gradient or
   pattern fill (background unknown), emoji-only text (glyphs ignore
   their fill), invisible text.
2. **Palette distinguishability — Advisory.** The categorical / ordinal
   color levels actually in use (from the color scale, not the whole
   theme palette): any pair within CIEDE2000 ΔE 10 as-is ("are too
   similar") or under a protanopia / deuteranopia / tritanopia
   simulation (Machado 2009, severity 1; "aren't colorblind friendly")
   names the two levels. Six pairs are listed, closest first; the rest fold into
   one "N more pairs" row. Skipped for gradient (quantitative) color.
3. **Color is the only cue — Advisory.** Color maps a categorical /
   ordinal field and nothing else tells its levels apart: not Shape or
   Pattern on the same field **where the chart mode draws it** — Shape
   counts only when the mode's marks are glyphs (`canvas.shapeRole`
   "glyph": points, radar; not bars, tiles, wedges, regions or areas);
   Pattern counts as the line dash on a drawn line (`connectionRole`
   "line" with a Connection field) and as the fill pattern elsewhere,
   unless two or more of the levels are set to no pattern / a solid
   line — not data labels whose text includes the
   field, not X / Y / a facet on the same field — and the level colors
   do not all differ by at least 3:1 in luminance (WCAG's accepted
   non-hue cue; such levels still separate in the black-and-white
   preview). Always the WCAG 2 ratio, whichever model rule 1 measures
   with: this is two fills side by side, not text on a background.
   Where no point glyph is drawn (intervals drawn as a Box — a
   candlestick — or drawn alone with nothing on the measure axis),
   Shape doesn't count, and Pattern is read off the Interval fill's
   picks (a level with no pick draws plain). The advice (here and in
   rule 2) names only the channels that can act on what the chart
   draws (`secondCues`): Pattern and Shape on a scatter, Pattern alone
   on a candlestick.
4. **Red–green ordered palette — Advisory.** An ordinal palette or a
   color gradient whose two ends are a red and a green (e.g. the
   Stoplight presets, RdYlGn), which red-green color-blind readers see
   as the same muddy hue.
5. **Small text — Advisory under 9pt, Fail under 7pt.** Resolved size in
   points (the UI's unit: px × ¾), grouped by kind of text and level;
   worded "is too small" without the size.
6. **Faint or thin marks — Advisory.** Mark opacity under 40% (the
   overall Opacity, when no field is mapped to opacity); line thickness
   under 1px on a cartesian chart that draws lines from Connection; mark
   outlines under 1px when an outline-color field makes them carry data.
7. **Hover-only values — Advisory.** Tooltips are on and no data labels
   are drawn or mapped.
8. **Missing titles — Advisory.** On a chart with cartesian axes, an
   axis whose title was cleared ("has no title") or unchecked under
   Titles shown ("is hidden" — still an advisory, worded as a choice);
   and a drawn legend whose title is cleared or hidden.
9. **Description — Fail / Advisory.** The screen-reader description
   (§10d). **Fail** when the resolved description is empty or is just
   the visual's name on a chart with no title ("only the visual's
   name") — screen-reader users learn nothing about the chart.
   **Advisory** while the description is still the automatic one AND the
   chart has an (authored) title: "The screen-reader description is the
   chart title; write a sentence that states the takeaway, under
   Accessibility." Quiet once the user writes their own, and for an
   automatic description built from a subtitle alone.

No rule fires on the chart background itself or other theme styling as
such — only on text and marks drawn against it.

**What it does not do.** It reads the editor's render: it cannot see
hover tooltips' content, the published embed (or how a host page styles
around it), or keyboard / screen-reader behavior of an embedding page.
Of the chart's text alternative it judges only the description's
presence (rule 9), not its quality. Contrast is measured at each text's center only, so a label
straddling two fills is judged by what's under its middle. It is a
guide, not a WCAG conformance certificate.

**Never affects the chart.** The card and highlight layer are siblings
of the chart's scroll region, never inside the plot SVG or the chart
viewport, so the layout solver (which samples rendered tick labels),
exports and thumbnails never see them. Reading is strictly read-only —
the only chart-side change is a `data-vc-data-labels` marker attribute
on the data-label layer, used to word findings. Fill colors are read
from computed styles, which the black-and-white filter doesn't change,
so the two toggles work together (the highlights stay in color).

---

## 10d. Accessibility (description)

The LAST sidebar section, **Accessibility** (expanded by default), right
after Aesthetics & Theme. One option panel:

- Help line: "Read aloud by screen readers in place of the figure, in the
  editor, embeds and SVG exports."
- **Description** — a stacked label over a multi-line box (4 rows,
  grows with its text). While no override is stored the box SHOWS the
  automatic text as its real value (not a placeholder) and follows title
  / subtitle edits live. The first keystroke stores the box's text as an
  override (the label turns bold accent, the usual "changed" mark).
- **Reset to title** (right-aligned link) — shown only while overridden;
  returns to the automatic text.
- Clearing the box to nothing is an override of "" (it does not snap back
  to the automatic text); while it is empty a help line says screen
  readers hear the visual's name instead.
- Help line: "The Accessibility check (header button) reviews contrast,
  color-only encodings and text size."

**Automatic text** (`autoChartDescription`, `lib/accessibilityConfig.ts`):
the AUTHORED chart title and subtitle, each with runs of whitespace
collapsed and trimmed, each skipped when empty, each ended with a period
unless it already ends in `.` `!` `?` or `…` (optionally followed by a
closing quote or bracket), joined by one space — "Sales by region. 2024,
in USD." The title prefix is not included. Titles hidden by **Titles
shown** still count: the description is for readers who cannot see the
figure.

**Resolved description** (`resolveChartDescription`): the automatic text
when no override is stored, else the override trimmed; when that comes
out empty, the visual's name; empty only when the name is empty too.

**On the chart.** The plot SVG (`#vc-scatter-svg`, one per canvas, facets
included) is `role="img"` with `aria-labelledby` pointing at a `<desc>`
— its first child — holding the resolved description, so the description
IS the figure's accessible name. Its id comes from `useId` (sanitized to
a valid XML name), unique per mounted canvas. There is deliberately no
live `<title>`: browsers show an SVG `<title>` as a native tooltip over
every mark, on top of the app's own tooltips. The short title (chart
title, else the visual name) rides on the SVG as `data-a11y-title`. If
the resolved description is empty the SVG gets `aria-label="Chart"`.
The same render path runs in the editor, the `/embed/$visualId` page and
the published static embed. `<desc>` is not `<text>`, so neither the
layout solver nor the accessibility check measures it. Because the SVG is
an image to assistive technology, its inner text (ticks, titles, data
labels) is not read piece by piece; annotation TEXT is no longer
`aria-hidden` (only the decorative annotation shapes — rectangles,
circles, lines, arrowheads, text boxes — are), and data labels stay
hidden (the data table, §10b, carries the values).

**In exports.** The export serializations (`serializeChartSvg`,
`serializeEmbedCapture` in `lib/captureThumbnail.ts`) move the name to the
exported root — it matters for the SVG download; raster formats and
thumbnails carry it only in their intermediate SVG: `role="img"`, a `<title id="vc-export-title">` (the short
title) and `<desc id="vc-export-desc">` (the resolved description) as its
first children, `aria-labelledby` → title and `aria-describedby` → desc
(`aria-labelledby` → desc when there is no title). Nested plot clones are
stripped of their own role / desc, so the file carries one name and no
duplicate ids.

**Saved** per visual (`accessibilityConfig: { description: string | null
}`, `null` = automatic), draft key `vis-components:currentAccessibility`,
covered by undo. Optional: a visual saved before it existed (or a
malformed value) loads as automatic via `migrateAccessibilityConfig`, so
there is no content-version bump. A template never carries a written
description: saving one sets it back to automatic (`buildTemplateBody`),
updating one never writes one in, and a chart started from an older
template that still holds one starts automatic (`applyTemplateToDraft`;
§2.5).

---

## 10e. Helper tips and the Info tips board

**Helper tips** are the speech bubbles that point at a control and
explain it, each closed with a check button. Every tip lives in one
catalog, `src/tips/tips.ts`, grouped into short "moments"; the catalog's
header explains when each moment shows on its own (pacing, first sight,
dialogs) and the `?tips=reset|fast|off|on` preview switches. A tip points
at the element carrying `data-tip="<anchor>"`.

**Info tips** (header button, speech bubble with three dots;
`infoTipsModeAtom`) has three settings, one click each, in the order
**paced → all → paced → off → paced → …** (from "paced" a click goes to
whichever of "all" / "off" it didn't visit last; a fresh page goes to
"all" first):

- **Paced** (title "Info tips", plain icon) — the default: helper tips
  show on their own, as the catalog paces them.
- **All** (title "All info tips", filled purple like the other on
  toggles) — a "?" marker on every control in the current view that has
  a tip, the board below. Clicking a marker shows that tip.
- **Off** (title "Info tips off", the bubble inside a circle with a
  slash through it) — no helper bubbles at all, paced or board.

The title doubles as the accessible name, so the three settings are told
apart without the icon. On every page (library, editor, settings),
between the editor's Accessibility check and Settings; hidden on phones
(below `sm`), where the header must stay one line. Unlike the other
header toggles the setting is kept: device-local (localStorage
`vis-components:infoTipsMode`), across sessions, in step across tabs, and
across navigation, so on "all" the next view shows its markers too. The
`?tips=off` / `?tips=on` URL switches set it to off / paced (a browser that
used the old `?tips=off` flag starts on "off").

- **Which tips:** every catalog tip for this page (and sub-page `path`)
  whose anchor is on screen right now — visible, in the window, not
  covered. Pacing and "already seen" don't apply. A moment's `when` does,
  judged on the view as it stands (data loaded, chart drawn), with the
  sticky milestones ("has made a chart", visit count) treated as reached.
  Over a dialog only that dialog's tips show (Export, Edit data); an
  unnamed dialog shows none. Tips that share an anchor merge into one
  marker and one bubble, one paragraph each, catalog order.
- **Markers** (`layoutMarkers`, `src/tips/bubbleLayout.ts`): each tip
  shows as a small filled-purple circle with a "?" (hover label "Info
  tip"), on its control's top-right corner like a badge (mostly above
  the control, so a short control's text stays readable), kept inside
  the window and below the header. If another marker is already
  on that spot it takes the top-left, bottom-right or bottom-left corner
  instead. Markers follow scrolling and appear as controls come into
  view.
- **What a tip points at** (`targetRect`, `src/tips/tipDom.ts`; the
  pink ring and the marker, paced tips included): what the person sees
  of the control, not its whole HTML box. An element that paints no box
  of its own (no fill, border or shadow) is drawn in to its visible
  content plus 4px, on each axis where that frees 40px or more: a
  full-width section heading rings just its chevron and words, while a
  button's ordinary padding stays inside the ring. Whatever a scrolling
  ancestor hides is cut off (the Edit dialog's grid rings only the rows
  in view). Whether an element paints a box is judged once, so a hover
  fill never makes the ring jump.
- **Hand placement:** `src/tips/markerOffsets.json` lists, per tip
  anchor, how far (px) its marker sits from the default spot (or, with
  `"from": "left"`, from the same spot on the control's top-left corner;
  a drag records whichever side the marker ends nearer, so a marker near
  the left end of a wide control stays there at any window width); a listed
  marker sits exactly there (still kept inside the window), an unlisted
  one gets the default. To change them, run the dev server (`pnpm dev`;
  a deployed build ignores the switch) and open any page with
  `?tips=arrange`: Info tips turns to "all", every marker can be dragged
  (a plain click still opens its tip), and a bar at the bottom offers
  **Copy positions** (the file's new contents, to paste over it),
  **Undo my moves** and **Done**. Drags are a draft kept in that browser
  only; they reach everyone once pasted into the file.
- **Opening a tip:** clicking a marker shows that tip's bubble, pointing
  at the control (which gets the pink ring), exactly as a paced tip
  looks. One bubble at a time: clicking another marker swaps to it.
  Clicking the same marker again, the bubble's check, or Escape closes
  it; the marker stays, so the tip can be read again. The page stays
  usable underneath, and clicking elsewhere doesn't close the bubble. An
  open menu clears the markers (and the bubble) until it closes.
- While the setting is on "all" or "off" the paced tips wait; one that
  was up comes back on "paced". Opening a tip from its marker doesn't
  mark it seen.
  The board works under automation (the paced tips don't).

---

## 11. Annotations

A top-level "Annotations" section in the sidebar. Users can add
**rectangle**, **circle**, **line-segment**, **text**, and **image**
annotations to highlight regions of the chart or place a picture on
it. Each annotation's editor is
individually collapsible: a chevron in its header row toggles the
body, while a glyph of the kind (box / circle / diagonal stroke / "T" /
framed landscape),
the name, and the remove link stay visible so a long list remains
scannable by shape as well as by name. The name is plain text with a
pencil beside it, not an input box — an open box in the first row was
read as the annotation's content. A new annotation is named for its
kind and position ("Rectangle 1", "Circle 2", "Line 1", "Text 3",
"Image 1"),
numbered one past the kind's current count and skipping any number a
sibling already holds; the name is stored at creation, so it stays put
when earlier siblings are removed. Clicking the pencil or
double-clicking the name opens an inline rename box (Enter / blur
commits, Escape cancels); committing an emptied box reverts to the
numbered default. Existing annotations start collapsed when the panel
mounts; a freshly added annotation starts expanded. Each rectangle
has:

- A name (free text, defaulted as above; shown in the card header).
- **Adjust by** dropdown — Values, Pixels, or Percent. For Pixels and
  Percent a second **From** dropdown picks the corner the coordinates
  are measured from (Top left / Top right / Bottom left / Bottom right);
  Values has no corner and hides it. One set of coordinate inputs; the
  two dropdowns set their unit and origin, and switching either converts
  the stored numbers (through the axis span, or the rendered plot's
  size) so the annotation stays where it is. Switching unit keeps the
  chosen corner; coming from Values, Percent starts at the bottom-left
  and Pixels at the top-left. Saved as one flat `coordSystem` value
  (`percent` = percent from the bottom-left, `percentTopLeft`,
  `percentTopRight`, `percentBottomRight`, `pixels` = pixels from the
  top-left, `pixelsBottomLeft`, `pixelsTopRight`, `pixelsBottomRight`,
  `values`), so charts saved before the split read unchanged.
  - **Percent**: xMin/xMax/yMin/yMax are fractions of the plot's width /
    height (shown 0–100). From the default **bottom-left** corner 0,0 is
    the bottom-left spine corner and 100,100 the top-right. The other
    corners follow the pixel rule below — +x right and +y up from every
    corner, only the origin moves — so from the **top-right** the inside
    of the plot is negative x and y (−10% x is 10% of the width left of
    the right edge). Percent is still a fraction of the plot, so a spot
    outside it scales with the plot; use Pixels for that.
  - **Pixels**: whole px from the plot's **top-left corner**, +x right
    and +y up (so a negative y is inside the plot). This is the unit for
    anything placed **outside** the plot. A percent coordinate is a fraction of the plot, so one past
    0 or 100 sits a distance beyond the edge that grows and shrinks with
    the plot — while the chrome out there (panel titles, the chart-title
    band, cell margins) is a fixed pixel height. The annotation drifts
    across its neighbors as the viewport changes: a label 12% above the
    plot clears the panel title on a tall chart and lands on top of it on
    a short one. "14px above the top-left corner" is 14px on every
    viewport. It also makes the edge reserve (below) converge in a single
    extra solve, since a pixel-anchored annotation's spill no longer
    depends on the plot's size.
  - **Pixels (from bottom-left)**: the same unit measured from the
    plot's **bottom-left corner**, still +x right and +y up (so inside
    the plot is positive y and a negative y is **below** the plot). A
    pixel placement only holds still on the side it's measured from: a
    note hung under the plot in top-left px sits at `-(plot height + N)`,
    which scales with the plot again — and on a facet grid whose panels
    differ in height ("Apply to all facets" with, say, two stacked panels
    where the top one is taller), the same stored coordinate lands at a
    different depth under each panel. Bottom-left px puts it N px under
    every panel's own bottom edge.
  - **Pixels (from top-right)** / **Pixels (from bottom-right)**: the
    same again measured from the plot's right-hand corners. +x is
    still to the right, so a negative x is inside the plot and a
    positive x is beside it; y follows the corner's top or bottom edge
    as above. These hold a note beside the plot's right edge the same
    distance out at every width (and under every panel of a facet grid
    whose panels differ in width). All four corners share the same
    directions and the circle's on-screen px radius; only the origin
    moves.
  - **Values**: same fields are interpreted as data values along
    whichever encoding drives each axis (`x`/`y` for scatter,
    `length` for the measure axis in bars/areas, etc. — the mode's
    `annotations.xValueChannel` / `yValueChannel`). Modes with no
    value axis on either side — the pie variants, maps, and the
    structure layouts — disable Values mode (there is no scale a data
    coordinate could resolve against). Numeric axes
    use the linear scale. A date axis presents the same date box as
    the axis's Scale Min / Max bounds (type `YYYY-MM-DD` or pick from its
    month / year calendar) and stores the coordinate as epoch ms at
    local midnight, which the time scale places directly — the
    percent ↔ values toggle computes the same unit, so a converted
    position shows up as the date it fell on. Categorical/string-ordinal axes
    present a category dropdown and the rectangle spans between the
    selected categories' centers — the same positions line-segment
    endpoints land on.
- Fill color + fill opacity.
- Border color, thickness, opacity, and dash. Dash is the same
  None / dash-swatch / "+" button row the Pattern panel's
  regression-line control uses (swatches preview dashed / dotted /
  dash-dot); "+" opens a dasharray text box (e.g. `2,2`), and a
  custom dasharray wins over the swatch pick at render time.
- Layer toggle: **Behind chart** (under marks) or **In front** (over
  marks). It is the last row of every kind's Position subsection (one
  row, so no divider of its own).

**Circles** (`lib/circleAnnotationGeometry.ts`) are defined by a
center (x, y) and a radius, with the same Percent / Values coordinate
toggle. A circle always renders as a true on-screen circle;
`radiusAxis` selects which axis the radius is measured against in
Values mode. When that axis has data units (quantitative or
numeric-ordinal) the radius counts in them. When it has none —
categorical, string-ordinal, or temporal, so e.g. a tile chart with a
category on both axes — there is no axis unit a radius could count in,
so the radius box grows a **px / %** unit dropdown beside it, like
Caption's offset fields (`radiusUnit`):
a fixed on-screen px size, or a fraction of that axis's plot extent
(the same number Percent mode reads; the default, so a circle toggled
from Percent to Values keeps its size). Switching px ↔ % converts the
stored number so the circle holds its size, and "Adjust by" converts
against whichever unit is active. Circles share the rectangle's
fill/border/layer styling controls. **Line segments**
(`lib/lineSegmentAnnotationGeometry.ts`) run between two endpoints,
each in Percent or Values coordinates (the Position inputs call them
Left / Bottom and Right / Top). Their **Line properties** subsection
holds the stroke — **Color**, thickness, opacity, dash — and then the
line's ends:

- **Line cap**: a Round / Square segmented toggle. Square is a flush end exactly at the
  endpoint (SVG's butt cap — the same mapping the Connection and
  segment line caps use, and what every line drew before the option
  existed, so lines saved without the field keep their look); Round
  adds a half-circle past each endpoint.
- **Add arrowhead**: a checkbox that reveals the head's **Style**
  chips — Triangle, Stealth (notched), Open (a stroked chevron),
  Diamond, Circle — and a **Scale** multiplier. The head sits at the
  right / top endpoint, pointing along the segment. It is sized from
  the line thickness (one unit = the thickness, floored at 1px; the
  head is 4 units long and 4 wide, × scale), so thickening the line
  grows its head and the scale stays a proportion rather than a stale
  pixel count. The line's own stroke stops at the head's base (at the
  notch for Stealth; at the tip under an Open chevron), backed off by a
  round cap's overhang, and the line's opacity is applied to the line
  and head as one group, so a semi-transparent arrow never darkens
  where the two overlap. The head is explicit `<path>` geometry rather than
  an SVG `<marker>` — PowerPoint's SVG import drops markers — so it
  clips, scales, and exports exactly like the line, and the edge
  reserve (below) counts it. All of this is
  `lib/arrowheadGeometry.ts`; the cap and arrowhead fields are
  per-annotation (not theme-seeded) and reset against
  `DEFAULT_LINE_END_STYLE`.

**Text annotations** (`lib/textAnnotationGeometry.ts`) are plain text
drawn on the chart rather than a shape that contains text. They carry
the rectangle's full text styling plus a background box with a
**corner radius**, but that box is auto-sized to the rendered label
(measured at its actual font) plus the text padding — the user never
sizes it. That's why position is a single anchor point, x and y, with
the same Percent / Values toggle every other kind has:

- `y` always centers the box vertically on the anchor.
- **Align** picks which horizontal edge lands on `x` — `left`
  starts the box there, `center` straddles it, `right` ends there — in
  addition to aligning the lines of multi-line text. So the control
  stays meaningful for a one-line label, where line alignment alone
  would be invisible.

A text annotation with a blank label draws nothing at all, box
included (there is nothing to size the box to).

The text annotation's editor leads with its **Text** box, sitting
directly under the header outside any collapsible subsection — the
text is the annotation, so it is never hidden behind a collapsed
header. Its font controls follow in a **Text** subsection — **Align**
(which also sets the anchor), then the shared font
editor's Family · Color · Size · Weight · Style (italic / underline,
stored as `textItalic` / `textUnderline`; absent = off) — then Position
(ending with the layer toggle), then one **Box** subsection: Background
· Opacity · Corner radius · Padding · **Border** toggle · Border color ·
Border thickness · Border opacity · Dash. The Border toggle has no field
of its own: "on" means a visible border (thickness and opacity both above
0). Off stores thickness 0; on restores the last non-zero thickness (or
the default) and lifts an opacity of 0 to the default (or fully opaque);
the color / thickness / opacity / dash rows show only while it is on. (The rectangle keeps its optional
inner label inside its "Text" subsection — the same Align + font rows,
plus Padding, since a rectangle has no Box — after its separate Fill
and Border subsections, which circles share.)

**Image annotations** (`lib/imageAnnotationGeometry.ts`,
`lib/imageAnnotationFile.ts`) place a picture — a logo, an icon, a
small figure — on the chart. The picture is chosen from a file (PNG,
JPEG, GIF, WebP or SVG) and stored INLINE with the visual as a data
URL, so it travels everywhere the visual does: exports, embeds,
bundles, duplicates and templates (a logo survives "Save as new template";
value-mode placements are dropped like the shapes'). At import a
raster is downscaled to 800 px on its longest side and the data URL
capped near 400 KB — the visual's JSON carries it, and in browser-local
mode every visual shares one localStorage blob, so a photo-sized upload
is refused with a message rather than stored. A PNG over the cap that
has no transparency is re-encoded as JPEG; an SVG is kept as-is (it
stays crisp at any export size) and never rasterized. A fresh
"+ Image" has no picture yet and draws nothing until one is chosen.

**Stored addresses are checked where they are used.** A picture is
only ever held as data (`data:image/…`): an image annotation, a custom
image glyph and a library thumbnail draw nothing when their stored
value is anything else, an uploaded fill pattern draws the first
built-in pattern instead, and the server refuses a visual whose inline
thumbnail is not one. A font face's file is fetched only from
`https://fonts.gstatic.com/`. Every upload already stores these forms,
so this changes nothing for a picture or font added through the app;
it stops a saved or imported record from making each viewer's browser
(or a published embed) call an address someone else chose
(`src/lib/storedUrls.ts`).

Like a text annotation an image is a POINT: x / y are one anchor with
the same Percent / Values / Pixels toggle, and an **Anchor** picker
(Left / Center / Right × Top / Middle / Bottom) chooses which point of
the picture sits there — the center by default, a corner to tuck a
logo against the edge of the plot. Its size is a **Width** and a
**Height** in one **Unit** — px, inches or centimeters (at the
CSS-standard 96 px per inch, the same convention as the fixed canvas
size and export dimensions, so "2 in" exports at true size), or a
percent of the picture's own size (100% = the pixel size it was
imported at). Switching the unit converts both numbers so the picture
keeps its on-screen size. **Lock aspect ratio** (on by default) makes
either dimension recompute the other through the picture's proportions,
and the renderer derives the height from the width so the picture is
never stretched; unlocked, both are honored and the picture stretches
to fit. A **natural size** link beside Width (shown only while the
picture is scaled) returns it to 100%. The first picture sizes the
annotation to itself in px, capped at 200 px wide; a replacement keeps
the width already set (a locked height follows the new proportions).
**Opacity** fades the whole picture. A **Description** names it for screen readers — a described
picture is exposed as an `img`, an undescribed one is decorative and
hidden like the annotation shapes. Nothing about an image is
theme-seeded: a picture brings its own ink.

The editor leads with the picture itself — a preview and the Choose /
Replace image button — directly under the header outside any
subsection, then an **Image** subsection (Description · Width · Height ·
Unit · Lock aspect ratio · Opacity), then Position, which carries the Anchor rows ahead of the
layer toggle. The rendered `<image>` writes both `href` and
`xlink:href`, so desktop SVG importers (PowerPoint) read it too, and it
counts as ink for the fixed-canvas margins and the annotation reserve
like any other annotation.

New annotations seed their style (fill, border, text font, line
stroke) from the active theme's **Annotations** defaults (§12), and
each style control's reset link compares against and restores those
theme values. Text annotations read the theme's *Text annotations*
box defaults — separate from the shape fill so a text label can
default to no background — and share the theme's annotation *text*
font with the rectangle's inner label.

All five kinds render per-panel in PlotCanvas, using each panel's own
position scales in Values mode. An annotation may sit **anywhere on the
canvas**, not just inside the plot: Percent coordinates past 0–100 (or
below 0), Pixels outside the plot, and, on a single-panel
chart, Values outside the axis domain
place it beside the y-axis, above the title, below the x-axis, or past
the right edge, and nothing clips it. Like a wide legend, an
end-of-line data label, or the caption band, an annotation that would
run past the canvas edge **pushes the figure away**: the layout
reserves just enough room on that side (left / right / top / bottom)
and the plot shrinks (or, with scrolling or a fixed panel size, the
canvas grows) so the whole annotation stays in the viewport. Percent
coordinates are fractions of the plot, so the reserve is solved
iteratively (LAYOUT.md §2). The one case that still clips to the
panel's plot area is a **Values-mode annotation on a faceted chart**:
each panel draws it in its own data coordinates, and one whose range
falls outside a panel's (independent-axis) domain draws nothing there
rather than spilling into a neighbor — it keeps its true geometry and
only the in-bounds portion paints. The other exception is radar: value-mode circles are rendered inside
RadarPlot itself (via `computePolarCirclePixels`, since RadarPlot owns
the radial scales), and value-mode line segments, text and image
annotations are skipped on radar entirely; percent-mode shapes still
render normally there.

Annotations are per-chart and persist with the visual.

---

## 12. Theme

The Theme panel switches between system themes (Light, Dark) and
user-created custom themes. Settings → Themes hosts them the way the
library hosts visualizations: the landing page is a **gallery** of
theme cards grouped into the three folders the settings rail shows —
**System Themes** (the bundled themes; read-only in the UI, opened
straight into the read-only editor to inspect or copy), **Managed
Themes** (shared team-wide; opening or moving one passes the
administrator dialog, exactly like its rail entry) and **Custom Themes**
(editable by anyone — there are no user accounts yet) — and clicking a
card opens that theme's editor at `/settings/themes/<id>`. The two
locked tiers sit in tinted boxes (stone for System, purple for Managed);
nothing can be dragged into System Themes. As in the library's folder
tree, clicking a folder's header in the rail narrows the gallery to that
folder (`?folder=system|managed|custom`, the page heading becomes the
folder's name, with a "Show all themes" link); the header's chevron
folds the list without changing the page; and "Themes" or a click on the
rail's empty space shows every folder again. Each card's
picture is a **preview template**, not a stored thumbnail: one fixed
bar chart — the theme's name set as the title in its own title font, a
subtitle, one bar per color for the first six colors of the default
categorical palette (fewer when the palette is shorter), gridlines /
spines / tick labels in the text font, an axis title and a legend keyed
to the bars — drawn live as inline SVG from the theme's own fields,
using the same per-slot font fallbacks and per-axis gridline / spine
fallbacks a real chart resolves. A new or edited theme previews itself
immediately with nothing to generate. Cards carry a "Default" pill on
the default theme and a locked "Managed" / "Read-only" pill on managed /
bundled themes. The editor shows the same bar chart at the top, beside a
**sampler** of what it leaves out, with no caption under either panel:
every categorical and ordinal palette as rows of chips (default first),
every gradient as a ramp (the default first, a sampled preset when the
default names one), the pattern set on its background and on the
default palette's own colors with their paired pattern inks, the default
mark beside the connection / regression / distribution strokes, the
three annotation kinds (rectangle with inner label, text annotation
with its box, line), and the data-label, legend-swatch and map
leader-line styles. A third panel, editor only, is HTML: a sample hover
tooltip and a three-row data table drawn with the live renderers' own
classes and style helpers, so the theme's Tooltips box and Data tables
look (and the Auto colors' light / dark fallbacks) match a real chart.
All three redraw live as fields are edited.

**Switching the theme of a visual** (the Theme panel, or an API edit
naming a `themeId`) changes the visual's defaults, never a setting the
user made. Only theme-driven fields are touched at all (fonts, palettes,
default fill / shape / size / opacity, panel border,
legend placement and border, hover look, data-label and caption text,
data-table flags, map no-data colors), and each of those follows the
new theme only while it still sits at the outgoing theme's value: a
point size, legend position or title family the user set stays, exactly
as its changed dot (§4.6) says it would, and its reset link then
restores the NEW theme's value. Titles, alignments, per-category
overrides, hue configurations, annotations and every other user-driven
field are never touched. An API edit that supplies no outgoing theme
re-seeds every theme-driven field. The chart and legend backgrounds need
no step: on "Theme default" they store nothing and draw whatever theme
the chart is on, and a Custom one stays.
Theme settings:

- **Categorical palettes** — list of named palettes, each with colors
  and (optional) per-color pattern inks. Set a default palette.
- **Ordinal palettes** — separate list of named palettes from
  categorical, applied when a user maps an ordinal field to hue. Same
  structure (colors + optional pattern inks); has its own default
  palette setting.
- **Linear and diverging gradients** — for quantitative hue.
- **Defaults** — default fill, default shape, default radius, default
  opacity, fonts (separate for titles and text).
- **Global aesthetics** — **Backgrounds**: the chart's **Background
  color** and **Background opacity** (0 = transparent, the host page
  shows through), read LIVE: every chart whose Aesthetics → Chart
  background is "Theme default" draws them, so editing them restyles
  those charts. A theme saved with no chart background (the old
  "Transparent") reads as white at opacity 0, and an edit to either
  control writes both. **Panel border** is copied into a chart when
  it's created or switched to the theme.
- **Gridlines** — separate X and Y gridline color/thickness defaults.
- **Spines** — separate X, Y, and Polar spine color/thickness
  defaults. The polar spine covers radar spokes / perimeter and the
  chord ring axis. Legacy themes carrying only the old shared
  spine fields fall back to those everywhere.
- **Tickmarks, background colors, text encoding font,
  distribution overlay defaults, connection thickness, scale-channel
  min/max ranges** — all theme-controlled.
- **Intervals** (in the **Distribution, regression and intervals**
  group, after Distribution overlay and Regression line) — an
  **Interval line** and an **Interval fill** color: what the Interval
  row's strokes (error bars and their caps, a Segment's line, the
  Ticks, a box's or a bar's outline and median) and bodies (a band, a
  bar, a box) draw in while nothing is mapped to Color, and what their
  Color-following "Vary by" falls back to (§4.1). Both are empty by
  default and on both System themes: empty follows the marks' color —
  the line that color, the fill a pale version of it — which each row
  shows as its placeholder (for a chart in the theme's own fill color).
  Read live, like the legend swatch defaults: a chart that hasn't picked
  an Interval color follows a theme edit, and the Color menu's Interval
  swatches show the theme's color. Then the Interval line's **Line
  thickness** (error bars and their caps, a Segment's line, the Ticks)
  and **Outline thickness** (a box's strokes, a bar's outline) — two
  rows, because the two start apart: empty is 3 px and 1 px, shown as
  the placeholders, and both System themes leave them empty. Read live
  through ONE resolver (`intervalLineDefaultWidth`): a chart that hasn't
  set Size → Interval line's thickness draws at the theme's, the Size
  section shows it as its value and resets to it (its dot lights only
  for a thickness of the chart's own or a "Vary by"), a "Vary by" seeds
  every level at it, and the interval legend's untouched levels read it;
  a thick error bar's 2.5 × and a box median's 1.5 × scale from it. Not
  theme-controlled, like their siblings: its dash, line cap and gap
  fill (as a connecting line's), the band's 0.3 opacity (as the
  confidence band's 0.15), the Width, cap and tick lengths (as the box
  width), and the label placement and its 4px pad (as bar labels').
- **Data label defaults** — font size, weight, and style (italic /
  underline) used by the Data Labels layer. Applied when a chart is
  created or re-themed; the Data Labels panel's reset links restore
  these theme values. Themes saved before these fields existed fall
  back to the built-in defaults (11pt, weight 500, plain).
- **Caption defaults** — font family, color, size, weight, alignment and
  style (italic / underline) used by the Caption panel's text, plus a
  **Caption box** section: background color + opacity, corner radius,
  padding, and Border (on / off, color, thickness). Applied when a chart
  is created or re-themed (the caption's text and position / size
  nudges are user-driven and untouched); the Caption panel's reset
  links and changed dots compare against and restore these theme
  values. An unset family or
  color follows the Axis text font, so a dark theme's caption is
  readable without editing this section; unset size / weight /
  alignment / box keep the built-in caption defaults (13pt, weight 400,
  left, upright, 8px padding, transparent white box, no border).
- **Annotations** — the initial style newly added annotations get:
  fill color + opacity, border color / thickness / opacity / dash for
  rectangles and circles; font family / size / color / weight,
  alignment, and padding for annotation text (shared by the
  rectangle's inner label and text annotations); fill, border, and
  corner radius for the text annotation's background box — its own
  section, so text can default to no box while shapes stay filled;
  and color / thickness /
  opacity / dash for line annotations (a line's cap and arrowhead are
  per-annotation, not themed). The dash controls are the same
  None / swatch / Custom button rows the annotation editors use. Existing annotations keep the
  style they were authored with (re-theming never restyles them); the
  Annotations panel's reset links compare against and restore these
  theme values. An unset border color follows the fill color. Themes
  saved before these fields existed fall back to the built-in seeds
  (yellow 20% fill, invisible border, slate line, 13pt centered
  text).
- **Legend** — **Layout** (Position, Orientation) and the **Box**
  border (Border on / off, border color, corner radius) are copied into
  a chart when it's created or switched to the theme; editing the theme
  doesn't move existing charts. The Box **Background color** and
  **Background opacity** (0 = transparent) are read LIVE instead: every
  chart whose Legend → Box → Background is "Theme default" draws them,
  so editing them restyles those charts. A theme saved with no legend
  background (the old "Transparent") reads as white at opacity 0, and
  an edit to either control writes both. **Gradient legend**: the style (bar / discrete) is copied the
  same way, but the bar's look — length (blank = auto), thickness,
  corner radius, border thickness / color, tick length / thickness /
  color, and break-label alignment — follows the theme LIVE: a chart's
  bar fields stay empty until edited in its Legend panel, and an edit
  that matches the theme clears back to empty. Unset theme fields keep
  the built-in look (right, stacked, no border, #e2e8f0 / 6px corners,
  12px bar with 2px corners, no ticks or border). The legend entry
  labels' italic / underline sit with the other Legend text fonts
  under Text, falling back to the axis text style. **Swatch color**:
  the **Fill** and **Outline** a Length / Angle / Size / Opacity
  legend's swatches take (no hue to inherit), and the **Stroke** — the
  one color for a legend stroke with no color encoding: the Shape
  legend's glyph outlines and a thickness, part or interval legend's
  line or outline whose color varies by another variable (§8,
  thickness legends). Stroke is optional: empty is the dark #1f2937 the Shape
  legend has always drawn, shown as its placeholder; the System (Dark)
  theme sets its near-white ink (#FAFAFA) so it shows on the navy
  background. Read live; a visual overrides it with the Shape swatch's
  Outline color or a mark legend's Swatch color.
- **Legend swatches** — the glyph (rectangle / line segment / a shape
  from the palette), size, outline width, and outline color that the
  discrete swatches of a color / outline-color / saturation /
  brightness / pattern / opacity / rug legend section start with. A
  shape encoding's glyphs are never replaced (they ARE the key). The
  outline color is Auto by default — swatches that stand in for
  marks take the marks' outline color, aux-painted sections take the
  legend-swatch outline above — or a custom color. Read live: the
  Legend panel's Swatches groups show these values and store an
  override only when a visual deviates. Themes saved before these
  fields existed fall back to the historical look (rectangle, 5px, no
  outline).
- **Tooltips** — the hover tooltip's box: max width (what its text
  wraps against), corner radius, outline color and background color
  (each Auto — following the app's light / dark mode — or a custom
  color), background opacity, and the drop shadow's size, color, and
  opacity (size 0 = no shadow). Read live: the Tooltips panel's Box
  group (§10) shows these values and stores an override only when a
  visual deviates. Themes saved before these fields existed fall back
  to the historical look (240px, 6px corners, Auto colors, opaque, a
  12px black shadow at 15%). A **Hover** section sets what a new
  chart's Tooltips and hover settings start as — Show tooltips, Show
  tooltips only at points, Show hover, Hover over legend to highlight,
  Recolor hovered elements (+ color), Outline hovered elements (+ color,
  width), Fade other elements (+ amount) — copied in when a chart is
  created or switched to the theme (unlike the box, editing it doesn't
  restyle existing charts). The sidebar's reset links and changed dots
  compare against these. Unset keeps the built-ins (tooltips + hover +
  legend highlight on, fade 85%, recolor #FFD400 and a 2px #111827
  outline both off).
- **Data tables** — a **Defaults** section first: Show a data table,
  Placement, Max rows (empty = All) and Download link, copied into a
  chart when it's created or switched to the theme (unset = off, below
  the chart, 10 rows, download on); the sidebar's changed dots compare
  against them. Then the look of the optional data table under the
  chart (§10b), in the sidebar's order and wording: Title (family,
  size, weight — semibold by default — color, alignment), Header
  (family, size, weight — semibold by default — text
  color, background, and a Bottom line: thickness, 2px by default, and
  color), Table text (family, size, weight, color, Format first column
  like other columns — checked unless the theme says otherwise — a
  First column block with
  its own family, size, weight and color, and under Column
  alignment the Numbers & dates row — where number and date columns
  start; every other column starts left), Rows (border color, Striped
  rows, stripe color) and Caption (family, size, weight, color,
  alignment). Unlike the sidebar, the sheet keeps the
  stripe color, the bottom line's color and the First column block
  visible while stripes are off, the line is 0px or the first column is
  formatted like the others: a visual that turns them on still takes
  these values. Empty table-text rows follow the theme's
  text font, so they track a later Text fonts change; empty title /
  caption / header rows follow the table text; empty header background
  = none, empty header line color = the row border color, empty border
  / stripe = soft tints of the text color. Read live: the
  sidebar's Data table section shows these as its placeholders and
  stores an override only when a visual deviates. Themes saved before
  these fields existed fall back to the shipped look (base text font,
  semibold unfilled header over a 2px line, striped, numbers
  right-aligned). The bundled System themes set more than the shipped
  look: 10pt table text, a semibold first column of its own, a
  Quicksand title and a 10pt caption. System (Light) also fills the
  header pale pink (#FFCCD8) over faintly pink stripes (#FFFAFB);
  System (Dark) leaves the header unfilled and draws its bottom line
  in the near-white ink instead.
- **Maps** — default stroke (line color + thickness) for the leader
  lines that connect a map's data labels back to their regions ("Draw
  leader lines" in the Data Labels panel, §6). Seeded on chart
  creation and flowed through on a theme switch like the data-label
  font knobs. Themes saved before these fields existed fall back to
  the built-in defaults (#999999, 1px). A **No-data regions** section
  sets the No-data fill (regions with no matching data, and the world
  backdrop) and the no-data Pattern ink, seeded and re-themed the same
  way; a map quick-start pick keeps the chart's current no-data colors.
  Unset = stone-200 / stone-400; System (Dark) uses stone-700 /
  stone-500 so missing regions don't glare on its navy background.
- **Exporting** (last section of the sheet) — a **Units** select (px /
  in) governing both sections below; a **Canvas size** (Width × Height)
  a chart's canvas starts at the first time its "Set canvas size" is
  turned on (charts still start unsized; unset = 1000 × 600; never
  re-applied to a canvas that already has a size); and default **canvas
  margins** for visuals drawn on a fixed canvas (§13 "Canvas size"):
  Top / Right / Bottom / Left, entered in px or inches (a Units
  select; stored in px at 96 px/inch). The Units pick is also the unit
  a chart's canvas starts in when its size is first turned on, so the
  sidebar's inherited margins read in the same unit as the theme. A
  margin is the white space between the canvas edge and the nearest
  painted content, so 0 means flush. Read live: a visual inherits every
  side it hasn't set in its own Margins inputs (those show the theme
  value as their placeholder and a changed dot when the visual
  deviates), and editing the theme moves open charts. A blank side in
  the theme means auto — whatever the layout leaves. Stored sparsely as
  `exportCanvasMargins` + `exportMarginUnit`; themes saved before these
  fields existed set no defaults.

Custom themes can be set as the user's default; new charts pick that
up automatically. The Hue panel reads palettes from the active theme
live, so palettes added in Settings appear in the dropdown of open
charts immediately.

---

## 13. Aesthetics

A small catch-all panel:

- **Chart background** — **Theme default** (with a swatch of the
  theme's color, or "(transparent)") or **Custom**, which shows
  **Color** and **Opacity** (0–1; 0 = transparent, the host page shows
  through) beneath it — the same two choices as the legend's Box
  background (§8). Theme default stores nothing and follows Settings →
  Themes → Global aesthetics → Backgrounds LIVE, so a theme edit or a
  theme switch restyles every chart left on it; Custom stores
  `channelConfigs.background` `{ color, opacity }` and starts from the
  theme's look (opaque, when the theme's is transparent). The canvas
  paints it ONCE, on its outermost element (the fixed canvas's frame,
  else the legend layout, else the chart body or plot an embed part
  starts at), so a translucent background never stacks on itself; the
  data table and the image export's root take part in the same rule.
  Library cards paint it behind the (transparent) thumbnail, looked up
  through the visual's own theme. Data labels' default text-background
  fill and contrast read it composited over white. Charts saved before
  this (visuals v19) converted: a stored copy of the chart's theme's
  background became Theme default — compared with the theme itself
  where it is known (the system themes, a theme carried in a bundle or
  the stock examples), else transparent and System (Dark)'s navy count
  as copies — and any other color stayed as a Custom.
- **Canvas size** — a "Set canvas size" checkbox that, when on, draws
  the chart inside a fixed Width × Height rectangle (starting at the
  theme's Exporting ▸ Canvas size, else 1000 × 600, and in the theme's
  Exporting Units; px / in / cm display units at 96 px/inch; stored in
  px) instead of filling the viewport. Turning the size off and on again
  keeps the chart's own size and unit.
  Width and Height each show a reset link back to that starting size
  when changed. The editor shows the rectangle as a white canvas
  centered in a gray viewport; exports default to its dimensions. Scroll
  mode and the aspect ratio operate within the rectangle. Published
  embeds ignore the size (the iframe is its own canvas).
  **Zoom** (editor only): a floating pill in the gray viewport's
  top-right corner — − / percentage / + / Fit. − and + step through
  10–100%; zoom never exceeds 100% (the canvas is shown at most 1:1),
  clicking the percentage resets to 100%, and Fit shrinks the whole
  canvas into view and keeps it fitted as the viewport resizes. Zoom is a
  display-only CSS scale — the canvas still lays out at its true size,
  so exports, embeds, thumbnails and margins are unaffected — and it is
  not saved: it resets to automatic (100%, or fit-to-width on narrow
  screens) when a different visual opens.
  **Margins** (shown only with a canvas size): Top / Right / Bottom /
  Left inputs in the canvas unit. A margin is the white space between
  the canvas edge and the nearest *painted* content on that side — the
  chart title, an axis title or tick label, the legend box, a caption —
  not padding added on top of the layout's own slack. A blank side
  inherits the theme's Exporting default (§12) when the theme sets one,
  else it is auto (whatever the layout leaves today); either way the
  inherited amount shows as the placeholder and the spinner steps from
  it, and a side the visual sets itself carries the changed dot and a
  reset link that clears it back to inheriting. 0 puts
  the content flush against the edge. Enforced by measuring the rendered ink after
  each layout pass and shifting the chart box so the ink lands at the
  margin (LAYOUT.md §16); applies in the editor, in image exports, and
  in published embeds. Stored sparsely as `canvasSize.margins`.
- **Scroll mode** — "Fit" (canvas matches container, panels shrink to
  fit) or "Scroll" (preserve minimum panel/category sizes, scroll if
  needed). Avoids squishing very long or wide visuals so much that
  axis labels overlap.
- **Aspect ratio** — a "Fix aspect ratio" checkbox that, when on,
  reveals Width and Height inputs (default 1 : 1; each has a reset link
  back to 1 when changed). The plot area holds
  that Length : Width shape regardless of viewport size — the chart
  shrinks the longer dimension to fit rather than stretching to fill.
  The shrunk figure centers in the chart area, and the legend keeps
  its normal position relative to the figure (the figure + legend
  pair centers in the viewport).
  Faceted charts apply the shape to each panel individually. While
  on, the ratio overrides the Facet panel's Panel spacing and sizing (pixel
  panel width/height), proportional panel weights — differently
  sized panels can't all honor one shape — and scroll-mode panel
  minimums (panels shrink to fit instead of scrolling over blank
  canvas). Motivating case: hexbin
  plots — 1 : 1 makes the axes equal length, so hexagon cells render
  as regular hexagons instead of squashed ones.
- **Draw order** — which overlapping point marks paint on top
  (scatter, dot map, bubble map). "Dataset order" (default) keeps each
  renderer's native paint order: scatter draws rows in dataset order
  (later rows on top); the geo maps draw largest circles first so
  small bubbles stay visible. "Sort by field" stable-sorts marks by
  any dataset field before painting — ascending puts the highest
  values on top, descending the lowest; ties keep dataset order, and
  rows the field can't rank paint first (bottom) so they never win an
  overlap. Paint order only: connection lines,
  scales, and aggregations are unaffected. Sorting the data tray
  never changes draw order — the tray sort is view-only.
  **Draw axes behind marks** (checkbox, default off): by default each
  panel paints gridlines under the marks and the axis spine, ticks,
  tick labels, and title over them, so a bar or point that crosses an
  axis never hides it. Checking it paints the whole axis under the
  marks instead, so marks crossing an axis cover its spine and text.
  Applies to cartesian and radial axes alike (gridlines stay
  underneath either way); legends, annotations, and data labels are
  unaffected. Stored as `ChannelConfigs.axesBehindMarks` (sparse —
  absent reads as off).

---

## 14. Persistence & state

All editor state lives in Jotai atoms. In the default browser-local
mode it persists to the browser with no server or external database;
in server mode the same atoms route their content through the storage
adapter instead (see "Schema upgrades" below). Most state persists to
localStorage:
encodings, channel configs, labels, legend, tooltip, data labels,
annotations, theme, and the Visuals library. Each atom has a versioned
migration list so future schema changes don't break old saves.

Templates (§2.5) are visual rows with two OPTIONAL fields, `template`
and `templateId`; they ride the visuals migrations and needed no
version bump.

The Interval channel (§3.2) needed none either. Its single variable is
one more encoding key, `encodings.interval`, which a visual saved
before it lacks and loading fills from `emptyEncodings()`
(`hydrateVisual`); its pairs and Draw as are an optional
`channelConfigs.interval` (`{ pairs?: { from, to }[], drawAs? }` —
structured pairs, never joined strings; an emptied config is removed
rather than stored empty), and the Width is the measure axis's existing
`distributionOverlay.boxWidthScale`. Its two styling parts are more of
the same: `intervalFill` / `intervalLine` entries in the existing
`colorSlots`, `opacitySlots`, `saturationSlots` and `brightnessSlots`
maps (stored only once touched, like every part's), the Interval fill's
pattern picks beside the violin's on `channelConfigs.pattern`
(`intervalField`, `intervalOverrides`, … `defaultIntervalPattern`) with
the Interval line's dash (`intervalLineField`, `intervalLineDash`,
`customIntervalLineDash`, `intervalLineDashOverrides`,
`intervalLineCustomDashOverrides`), and the Interval line's thickness
on `channelConfigs.shape` (`intervalLineWidth`, absent = its Draw as's
default, with `intervalLineWidthField` / `intervalLineWidthByValue`) —
all optional, so no version bump, and all inside the channel configs
the undo history already snapshots. A rename follows a Vary by
variable into them (the pattern's `intervalField`, `intervalLineField`
and `violinField` and the shape's `intervalLineWidthField` included; a
renamed level, under a reshape, moves the per-level keys of whichever
variable drives them), a template's per-level maps union like every
per-value map, a published embed keeps its column, and a settings
patch reaches them by those paths — a thickness Vary by seeding its
levels as the Size section does (`intervalLineWidthVaryBy`, lib/
intervalLineStyle), the dash's stored as the Pattern section stores it
(`withIntervalLineDashVaryBy`). The derived "Intervals" (§3.3) adds
only optional markers beside those keys — `measureSource: "intervals"`
on the slots, `pattern.intervalFieldSource` / `intervalLineFieldSource`,
`shape.intervalLineWidthMeasureSource` — with its per-level picks in the
same per-value maps, keyed by the interval's slot, and a settings patch
reaches it the same way (`withIntervalsPartPicked`, the panels' pick;
what a patch brings of its own is kept). Both slices were already in the
draft the undo history snapshots and the save / load pair carries, so
a row pick that changes both (Two variables… clearing the single
variable) undoes as one step. The pairs
are field references: a variable rename rewrites them, a template
rebind matches each side against quantitative variables (emptying an
unmatched side), a published embed keeps their columns, a quick start
drops them, and switching the data set clears them. A chart spec
reaches the single variable as `encodings.interval` and the pairs and
Draw as through `settings.channelConfigs.interval`; sending both
shapes is refused.

Datasets (parsed CSV rows) are the exception — they persist to
**IndexedDB** (DB `vis-components`, store `kv`), not localStorage.
They can be large, and pooling them into the shared ~5 MB localStorage
budget previously starved thumbnails and silently dropped big uploads
on quota overflow. IndexedDB is durable, browser-built-in, and far
larger.

**Datasets load lazily.** Nothing reads row data until a visualization
actually draws it. What boots is a row-free metadata **index** (name,
fields, per-version ids/filenames/row counts, content hash) — the
authoritative list of which datasets exist. Opening a visualization
fetches the rows of exactly the one version it renders; a whole body
is only read for operations that genuinely need every version (append
a version, version management, bundle export/import) or as the
fallback for data stored before the per-version split, which is split
on the way through so the cost is paid once. While rows are in flight
the canvas shows a distinct loading state and must NOT mount the plot
SVG (the thumbnail capture pipeline reads any non-zero-sized plot SVG
as a finished chart, so an empty one would be saved as a blank
preview). Once mounted, the plot SVG carries `data-unmeasured` until
its container has reported a size — for one frame after mount, and
for as long as the host is hidden — because the solver has no room
then and collapses the canvas to its chrome; every capture (the
autosave thumbnail, the library's offscreen refresh, image export)
refuses that frame, the autosave keeping the old picture and stamp so
the library re-renders it instead. The autosave does the same while the
pointer rests on the plot or the legend (`chartUnderPointer`): a hover
redraws the chart for the pointer — the hovered series strong, the
others faded — and that must never be stored as the visual's preview.
Saves are upsert-only — the in-memory record is a subset of
the store, so absence never implies deletion; deleting a dataset is an
explicit operation that removes its body, its per-version rows, and
its index entry together. Deleting a single VERSION (only the Data
tab's "Deleting stored versions" does, §2.4a) propagates too: a
save diffs the dataset's versions against what the store held before
the write and deletes the removed versions' stored rows (one shared
implementation, `lib/storage/syncDatasetVersions.ts`, serves both the
IndexedDB layer and the HTTP adapter — its skip-cache keys on the rows
array, so a metadata-only edit like a version note never re-writes
rows). The IndexedDB layer writes first and deletes after; the HTTP
adapter asks to delete FIRST, because the server may refuse a delete,
and the server removes the rows only with the save's last write, the
metadata (§2.4b, "The save sequence"). Any mutation that changes a dataset's content (append a
version, or a rename — the name is part of the hash) recomputes the
cached `contentHash`, which the upload-time duplicate hint compares
against. The full-corpus read (`adapter.snapshot.datasets`: in
browser-local mode `loadDatasetsAsync`, in server mode the bare
`GET /api/datasets`; for bundle export and import only, §2.4b, rule 5)
is all-or-nothing: an index-listed dataset whose body can't be read
makes it throw rather than silently produce an incomplete backup.

Storage layout, browser-local mode: one **body key** per dataset (the
authoritative, versioned, migratable record), one **index key**
(metadata for all datasets), and one **rows key per dataset version**.
The index and version keys are derived caches of the bodies: they are
tagged with the datasets schema version but never migrated — a stale
tag discards the cache and rebuilds it from the bodies, which flow
through the real migrations. A one-time migration moves any legacy
localStorage datasets blob into IndexedDB, and a second one-time split
moves the single pre-split IndexedDB blob into per-dataset keys. A
synchronous localStorage bootstrap still serves first paint, tests,
and IndexedDB-less environments — in browser-local mode only: server
mode ignores it (the server is the store; merging a leftover local
blob would resurrect ghost datasets and upload them on the next save).
The body keys hold ONE dataset each, so they migrate through
`datasetBodyMigrations`; the legacy blob migrates through the
record-shaped `datasetsMigrations`, which is DERIVED from the per-body
steps — a version bump appends one step and both shapes follow.

Server mode mirrors the shape: `GET /api/datasets?view=index` serves
the metadata index (a pure SQLite read; the bare collection GET keeps
returning full bodies for not-yet-reloaded tabs during a rolling
deploy), `GET /api/datasets/:id` one body, and
`GET /api/datasets/:id/versions/:vid` one version's rows (stored gzip
passed through untouched, ETag/304 on revisit). Metadata and
per-version bodies are derived by the CLIENT and PUT alongside each
body write — the server never parses dataset bodies. A missing
metadata row (pre-upgrade data, or a body written without its
follow-ups, e.g. by an old bundle mid-deploy) is served as `null`,
which means "derive me", never "deleted": the client reads the body,
derives, re-splits the versions, and writes the version rows and the
metadata back under the tag of the body it read — metadata
strictly LAST, and only after the version sync succeeded, so a crash
or failed sync reads as un-hydrated (repaired next boot), never as
stale-but-trusted. Two write-path guards keep deleted rows from
resurfacing: a body PUT without the client's `x-vis-versions-managed`
header (an old bundle mid-deploy, which issues no version follow-ups)
makes the server purge that dataset's stored per-version rows — they
describe the previous body — and a version PUT whose parent dataset
does not exist is a silent no-op (mirroring the meta route), so a PUT
racing the dataset's DELETE can't resurrect it. Every write to a stored
data set — body, metadata, version rows, deletes — names the body it
was made from in `If-Match` and is refused (428 without one, 412 with
an old one) otherwise, and the server refuses (423) to delete what a
stored chart or a published copy uses; §2.4b has the rules, the save
order and every path. Every lazy read first
consults the content-version gate below, so migrations and the
newer-than-this-build refusal apply to the lazy paths exactly as they
do to the eager one (one shared stamp-policy helper enforces both).

**Saves send only what changed.** The server-mode adapter keeps, per
collection, a baseline: each item's text as last read or saved. A
whole-collection save (`saveVisuals`, `saveFolders`, `saveThemes`, …)
PUTs the items whose text differs from the baseline and DELETEs the
items the baseline has and the saved list lacks
(`lib/storage/httpAdapter.ts`, `syncCollection`). Only the store's boot
reads (`loadVisuals`, `loadFolders`, `loadThemes`, …) set a baseline,
because only their answer becomes what the session holds. A read that
only looks — a bundle download, import's collision checks — goes
through `adapter.snapshot`, which records into a throwaway map; a
download that once reset the visuals baseline made the next save delete
every chart other people had created since the tab loaded
(`adapterReadCallers.test.ts` holds the list of files allowed to call
the `load*` methods; §2.4b, rule 5). Data sets are the exception: their
saves are upsert-only, conditional and in a fixed order (§2.4b), and a
data set is deleted only by an explicit `deleteDatasets`.

**Thumbnails travel as files in server mode.** A visual's thumbnail is
a PNG data URL everywhere in memory, but the base64 run inside the
visual's JSON tripped the SQL-injection rules of the WAF in front of the
hosted deployment, so the server-mode adapter never puts it in the
item body. The visual's JSON goes up WITHOUT the key (the server reads
an absent key as "leave the stored preview alone"), then the preview
follows as a multipart file — `PUT /api/visuals/:id/thumbnail`, one
`thumbnail` part named `thumbnail.png`, the browser's own boundary, no
Content-Encoding — and only when it differs from what the server is
known to hold, so a rename does not re-upload the preview. An explicit
`thumbnail: null` stays in the JSON: that is the clear. A thumbnail
that is not a decodable PNG (another media type, bad base64, no PNG
signature — only an imported bundle could carry one) is not sent at all:
never inline, and never uploaded only to fail. The route is strict: the
body must be well-formed multipart (no preamble, nothing after the
closing boundary) holding exactly one part, a `thumbnail` file, and that
file a PNG (signature-checked, 2 MB cap); anything else is a 400. It 404s for a visual that is
not stored (the JSON always lands first, and a thumbnail trailing a
DELETE must not resurrect the row), and stores the same data URL the
inline path always kept in the thumbnail column — so every reader,
`?thumbnails=0` included, is unchanged, and an inline `thumbnail`
string from a browser still running the previous bundle is still
accepted. A failed upload leaves the JSON saved and the item out of the
adapter's baseline, so the next save retries both (the repeated body
PUT is idempotent).

The adapter classifies each visual's change against its baseline before
writing (compared structurally, so key order doesn't count). A change
that is ONLY `updatedAt` / `updatedBy` sends nothing. A change that is
only the preview (`thumbnail` / `thumbnailAt`) sends only the picture —
`PUT /api/visuals/:id/thumbnail` with `x-vis-thumbnail-at: <thumbnailAt
in epoch ms>`, which the server stores as the row's `thumbnailAt`
without touching anything else — and never the body: the library's copy
of a visual can be much older than the stored chart, and re-sending it
would overwrite a newer edit. Clearing a preview is still a body write
(the explicit null). A body change with a new preview keeps the order
above: JSON, then the picture (stamped the same way).

**Schema upgrades reach server-stored work too.** In browser-local
mode every persisted key carries its own version stamp, so an app
update that reshapes saved data migrates it on the next read. A
self-host server stores bare items with no stamp, so the version is
carried out of band: `/api/content-versions` holds one number per
collection, the client applies any missing migrations on load, then
writes the upgraded items and the new stamp once — so the upgrade
happens once per server, not once per page load. Folders are the one
collection with no version (they have never needed a migration) and
are passed through untouched. Data sets are brought forward one at a
time, before the first lazy read: each is read with its tag, and a body
the migration changed is saved under that tag like any other save
(§2.4b, rule 1); the stamp moves only once every one of those saves
landed. A data set whose save failed outright (no answer, a server
error) fails every lazy data set read, and the next one tries the pass
again; one whose save the server refused three times running is left
behind for the session instead (logged, still listed, its own reads
refused), so the rest of the library loads, and the next session tries
again. The whole-corpus read (bundle download and
import, `adapter.snapshot.datasets`) migrates in memory and writes
nothing.

Two cases deliberately refuse to load rather than guess. A collection
stamped NEWER than the running build means an older bundle is looking
at newer data: migrations only run forward, and saving back what the
old build made of the new shape would drop whatever the new shape
added — so it errors, the same way the server refuses to start against
a future database schema. (Practically: after a deploy, anyone still on
the previous bundle must reload.) A migration that throws also fails
the load, so a half-migrated collection is never written over the
user's work. A collection with no stamp at all is read as *already
current*, not as version zero — the stamp shipped with the first
server able to outlive an app update, so an unstamped server's rows
were written at the current shape, and re-running migrations over them
would corrupt data rather than repair it.

**Saved keys are structured, never joined.** A saved setting name or
value is never built by joining user values with a delimiter or a
control character — a joined string is ambiguous when a value contains
the joiner, and anything that inspects stored content judges it on its
face (the hosting firewall flags a control character in a setting name,
and read a `__all__|Type of System` panel key as a shell pipe). Where
two user strings identify one thing, they stay two keys or a pair: a
split composed label's per-variable styling lives under
`dataLabelsConfig.pieces[labelId][field]`; a grid facet panel is
referenced as a `{ row, col }` pair in every facet scope (`facetKeys` on
annotations and data labels) and keyed row-then-column in
`gridPanelAxisOverrides`; a wrap panel is its facet value, kept
verbatim (what users type is theirs, pipes and control characters
included — nothing is sanitized). In memory the renderer still keys
panels `row|col` and a split piece `labelId + U+001F + field`; those
keys never leave memory. The visuals v6→v7 migration rewrote the
joined shapes once, and the same idempotent rewrite
(`lib/savedKeyStructure.ts`) runs on every open, save, JSON import and
example seed, so a chart in the old shape (an old export, a draft from
an older build) keeps loading and is structured on its next save. Old
exports import unchanged.

**A build behind the server's content schema cannot write.** Chart
saves carry no version of their own, so a tab still running the
previous bundle after a deploy would otherwise write the previous shape
back over migrated content, and nothing would migrate it again. Every
write to a versioned collection (and a published embed, whose payload
is a visual) names the content version its build writes
(`x-vis-content-version`); the server refuses one behind the stored
stamp — or naming none, which is every build before the header existed
— with 409, and a stamp can only move forward. An unstamped collection
(a server no build has written yet) takes any build's write; a build
AHEAD of the stamp is the current build migrating before it moves the
stamp. On a 409 the client stops attempting writes and shows a banner
asking for a reload; the editor draft lives in localStorage, so the
reload picks the unsaved work back up. Navigating within the old tab
does not help — the library is a client-side route — only a reload (or
a new tab) fetches the current build.
A pre-pair grid key is split only where the split is certain: a
row-only / col-only key (its `__all__` side gives it away) or a
full-grid key with exactly one `|`. One with more pipes is never
guessed at; it keeps naming its panel by key, and the editor's save,
which can see the rendered panels, resolves it against the data.

Visuals are listed in a Visuals library (separate page) — load,
rename, duplicate, delete, organize into folders. Folder organization
is drag-and-drop as well as button-driven: sidebar visual rows and
grid cards drag onto sidebar folders (or "All visualizations" for the
root), cmd/ctrl-click and shift-click build a sidebar multi-selection
that drags as a set, and folders drag onto other folders to re-nest
(cycles and no-op moves are rejected — no highlight, drop ignored).
A visual is renamed from the sidebar without opening it: hovering its
row reveals a pencil (always shown on touch), and clicking it swaps the
name for an inline box — Enter / blur commits, Escape cancels, a blank
name is ignored. The rename is catalogue metadata like a move, so it
doesn't bump the visual's updated time or mark its preview stale.

Folders are listed alphabetically until the user says otherwise. A
folder dragged onto the *middle* of another folder's row nests inside
it, as above; dragged onto the top or bottom quarter of a row it takes
that position among the row's own siblings instead, and an insertion
line — rather than the nest highlight — shows where it will land. Hand
placement sticks: the first such drop in a sibling group freezes the
alphabetical order everyone was already looking at and moves only the
dragged folder, so nothing else jumps. Every folder list follows the
result, the Move… pickers included. Later folders created in that group
are appended at the end; nesting a folder somewhere else forgets its
position, returning it to alphabetical among its new siblings. Visuals
nested under a folder stay alphabetical — the table's own sort controls
are the way to re-order those.

Selecting a folder in the sidebar shows the visuals of its entire
subtree — descendant folders included — in both the grid and table
views. Selecting also *enters* the folder: the tree re-roots on it, so
its row sits at the top (always open, no chevron) over its own
subfolders and visuals, and the folders that were beside it drop out
of view — a long top level stops competing with the folder's contents.
A crumb trail above the row ("All visualizations › parent › …") leads
back out one level or all the way, each crumb a click and a drop
target. A folder's **name** is what enters it (so does the keyboard:
the name is the row's Tab stop); its **chevron** only opens or closes
it in place, selecting nothing, so several sibling folders can be open
at once for comparison. The header's "+" makes a new folder where the
user is — top level in the full tree, inside the entered folder
otherwise. "All visualizations" shows everything; clicking the sidebar's
empty space — below or between the rows, not on one — shows only the
visuals that aren't in any folder (the page heading reads "Not in a
folder"; no folder row is highlighted), so what still needs cataloguing
is one click away. That
selection is a URL state (`?folder=unfiled`) like any folder and is
remembered across visits the same way. In the full tree the visuals in
no folder list flat below the folders, in one block that stretches over
the sidebar's leftover space, as in the Data tab's rail (§2.4a; the two
share `library/components/UnfiledBlock.tsx`). While the block lists any,
its first line is a quiet caption, "Not in a folder" (small muted text,
indented to the names): a line of text, not a row — no chevron, no
hover of its own, not a control or a Tab stop. The block tints on hover,
with a faint dotted outline, and is ONE click target: a plain click
anywhere in it, the caption and the empty part of a visual's row
included, shows the visuals in no folder. There only a visual's name
opens it — the link is sized to its text and underlines on hover, and
the row takes no highlight of its own (a selected row still reads
selected). A cmd/ctrl- or shift-click anywhere on such a row still
selects instead, the pencil still renames, the row still drags from
anywhere and takes drops, and a template keeps its chip beside the name.
A visual's row inside a folder is one link across the row short of the
pencil, chevron gutter included, and highlights on hover. Checking one or more visuals (the card checkbox in grid view,
the row checkbox in table view) raises a bulk-action bar above the
listing with **Move…**, **Duplicate…**, **Download**, **Delete** and
**Clear**. The first three are ordinary (brand-colored) buttons,
**Delete** is red throughout — including the edges the filled button
would otherwise inherit from the brand style — and **Clear**, which
only undoes a selection, is a plain text link.

**Duplicate** asks where the copy goes (the same destination-folder
picker as Move, pre-set to the originals' shared folder). Duplicating
ONE visual — a card's Duplicate button, or a selection of one — also
asks what to call it: a name box above the folder list, starting with
"<name> (copy)", or "<name> (copy 2)", "(copy 3)", … when a live visual
already has the earlier ones (`copyName`), selected whole so typing
replaces it. A name another live visual has is refused, as the Save
button refuses it; a blank box falls back to "<name> (copy)". With no
folders the dialog shows the name box alone. Several visuals at once
get no name box: each copy is "<name> (copy)".

**Previews refresh themselves.** A card's picture is captured when the
visual is saved, and the visual remembers when (`thumbnailAt`, stamped
only by a capture that actually produced a picture). Whenever the
listing changes — a folder is opened, a search or data-set filter
narrows it, a visual lands in it — every listed visual whose preview is
missing or provably stale is re-rendered in a hidden offscreen embed,
one at a time, and its new picture stored without touching
`updatedAt` (in server mode only the picture is uploaded, never the
library's copy of the chart — see "Thumbnails travel as files"). "Provably stale" means the stamp is behind the visual's
last save (a save mid-render keeps the old picture and the old stamp),
behind the version the visual draws (its own pick from its own list,
`visualVersionId`; a version another visual added to the same data set
never marks this preview stale), or absent altogether (saved
before stamps existed) — or, whatever the stamp says, the stored
picture is far too small to be a capture of the chart (its longest
edge under 60% of the 480px every capture scales to, or of a smaller
fixed canvas's own longest edge): the mark of a capture taken from the
chart's unmeasured first frame by older builds, which the offscreen
re-render replaces once. The card being re-rendered shows a small
spinning refresh badge over its picture, and reads "Rendering
preview…" in place of "No preview". Each visual is attempted once per
session per (save, version it draws), so one that can't render doesn't
burn its timeout on every visit; the session-only example visuals are
skipped, since their stamp could never persist. Leaving the library
stops the run at once, restoring the editor's draft keys before the
editor mounts. The hover refresh button on a card still forces a fresh
capture — the recovery for a picture that captured badly even though
its stamp reads as current — and the header's **Regenerate N previews**
still fills missing ones in bulk.

**Trash.** Deleting a visual — the card's trash icon or the bulk bar's
**Delete** — moves it to the Trash immediately, with no confirm step:
the Trash is a round floating can fixed to the bottom-right of the
library page, badged with how many visuals it holds, and restoring one
is a single click there. A trashed visual carries a `deletedAt` stamp
(sparse; no storage version bump; an absent or `null` `deletedAt` both
mean live, read only through `isTrashed`) and keeps its row, thumbnail, embed
instances, published files and data set: nothing cascades until it is
purged. While trashed it is hidden from the grid, table, folder tree,
data-set filter, name-collision check, "Regenerate previews" count and
library-bundle export (`liveVisualsAtom` is what every listing reads;
`visualsAtom` still holds it for id lookups, reference sweeps and
writes), `/editor/<id>` bounces to the library like an unknown id, and
`/embed/<id>` shows its not-found state (published static embed files
are untouched). The Trash panel lists trashed visuals newest-first
with **Restore** and **Delete forever** per row and **Empty trash**
(red) in the footer, which asks once inline before purging. Restore
puts a visual back at the root if its folder has since been deleted
and as "Name (restored)" if a live visual has since taken its name.
Purge — Delete forever / Empty trash — is where the old delete cascade
runs: unpublish embeds, drop embed instances, hard-delete the row, and
start the editor's draft over (`resetEditorDraft`, what New
visualization runs) when it is a draft of a purged visual, so nothing
sees a draft of a visual that no longer exists. The rows go at once;
the unpublish requests are awaited — for the links this tab holds and
for every other link the store holds for those visuals (read through
`adapter.snapshot.embedInstances`: one published, or republished under
a new publish id, from another tab since this one loaded; its record is
entered into this tab first so its removal is saved; when the store
cannot be read, the purge goes ahead with the links this tab holds) —
and a link whose public files could not be removed KEEPS its record — its
`publishId` is the only way to remove them later, and it still pins its
data version on the server (§2.4b, rule 3). The panel then opens (again,
after Empty trash closed it). Every such record is listed there, worked
out from the stored records rather than remembered by the page, so a
reload, another page or another tab's purge loses none: a published
record whose visual is in no list this tab holds, Trash included
(`orphanedLinkCandidatesAtom`, `store/useDeleteVisuals.ts`), counted
only once the visuals and the records have both come from the store,
and offered only once a fresh read of the stored visuals
(`confirmOrphanedLinks`, `snapshot.visuals`) has no visual of its
either — a visual created in another tab since this one loaded looks
missing from here, and removing its link would take down a live page.
An amber box says "The published page of a deleted visualization is
still online. Remove its link to take it down." ("3 published pages of
deleted visualizations are still online. Remove their links to take
them down."; `linksLeftPublicText`) and lists each page, by the
visualization's name when this tab purged it, else by its address, with
a **Remove link** text button (`useRemoveOrphanedLinks`: the store is
asked again, then the page is unpublished and the record dropped once
it is down; "It could not be removed. Try again." beside it when not).
Trashing leaves that
draft as it is: the visual still exists and counts on its own, and
`/editor/<id>` won't open it until it is restored.
Purging never deletes a data set by itself: data sets live in the Data
tab (§2.4a) and stay there. Empty trash's inline confirmation
("Permanently delete 3 visualizations? This can't be undone. … Their
data sets stay in the library's Data tab.") does, though, name the data
sets the purge would leave with NO visualization at all
(`datasetsFreedByPurge`, `library/lib/dataTrash.ts`): every visual
bound to the data set, live or trashed, is among those being purged,
the editor's draft is no user of it (only an unsaved draft with it bound
is: a draft of one of the visuals being purged counts for nothing,
`editorDraftUse`, so a visualization trashed straight after editing it
still has its data set offered), it is not already in the Data trash,
and not a stock data set (§2.4a, the app's). Who uses a data set
is the one count the Data tab's Move to trash reads
(`datasetUseCounts`), so a data set any other visualization uses is
never listed. When one qualifies, a section under the warning reads "1
data set is used only by the visualizations being deleted:" ("… by the
visualization being deleted:" when the Trash holds one), the data set's
name with its latest version's "1,204 rows × 6 columns · 88 KB" (no
size when none is stored), and an UNCHECKED checkbox "Also move this
data set to the Data trash". With several, it reads "3 data sets are
used only by the visualizations being deleted. Also move to the Data
trash:" over one unchecked checkbox per data set (its name and the same
facts). A muted line ends the section: "Data sets in the Data trash can
be restored from the Data tab." Cancel forgets the choices. Confirming
with nothing checked leaves every data set as it was; a checked one is
moved to the Data trash once the visuals' save has landed (none when
it fails), through the Data tab's own Move to trash
(`useMoveDatasetsToTrash`, `library/hooks/useDatasetActions.ts`), which
checks again at that moment that nothing uses it — restorable there,
never deleted here. When no data set qualifies the confirmation is
exactly the one above. Delete forever on a single row asks nothing: it
deletes at once, and its data set stays. Afterwards a status line
(`role="status"`) at the top of the panel says what it did: "Deleted
“Q3 revenue”." When that purge left data sets nothing else uses (the
same `datasetsFreedByPurge` rule, worked out before the purge, as the
confirmation does) it goes on: "Deleted “Q3 revenue”. “sales” is no
longer used by any visualization." followed by a text button **Move it
to the Data trash** (several: "Deleted “Q3 revenue”. 2 data sets are no
longer used by any visualization: “A”, “B”." and **Move them to the
Data trash**). Nothing moves unless that button is pressed. Pressing it
waits for the purge's save and moves them through
`useMoveDatasetsToTrash`, which checks again at that moment that nothing
uses them; the line then reads "Moved to the Data trash. It can be
restored from the Data tab." ("They can be restored …"). One that came
into use meanwhile stays ("Nothing was moved: “sales” is in use now."),
and a purge whose save failed moves nothing ("Nothing was moved:
deleting “Q3 revenue” didn’t save."). The line clears when the panel
closes or another delete happens. Nothing expires on its own; the
user empties the Trash.
(`lib/visualTrash.ts`, `store/useDeleteVisuals.ts` — `useTrashVisuals`
/ `useRestoreVisuals` / `usePurgeVisuals`, `library/TrashButton.tsx`.)

**Download** writes the
checked visuals — with their data
sets, folder chains and custom themes — as a library bundle, the same
JSON Settings → Sharing imports (see "Single-file distribution &
library bundles"), so a single chart can be handed to a colleague
without exporting the whole library. One checked visual downloads as
its own name sanitized to a filename (`q3-revenue.json`); any other
count downloads as `library-bundle.json`. The bundle is read through
the storage adapter's `snapshot` (`buildBundleForVisuals`), so it is
correct in server mode as well and changes nothing the next save is
compared against (§2.4b, rule 5); the
button reads "Downloading…" while it builds and reports a failure
beside itself rather than losing the selection. Selection is scoped to
what's visible: changing folder, filter or search drops any checked
visual that scrolls out of the result set, so a bulk action can never
catch a hidden row. The folder sidebar is drag-resizable via the handle on its
right edge (208–480 px; width persists across reloads, independent
of the editor sidebar's width). Embedded iframes
sync via an embed-instances mechanism so live previews update when
the source visual's dataset version changes.

### Export & embed

One modal ("Export this visualization", `components/ExportModal.tsx`)
with two tabs named by what the user wants: **Save image** (a
file) and **Publish** (a public copy to link from slides, documents
and web pages). It has two ways in, and each lands on its own tab:
the editor's **Save** menu has **Save image…** (last item, after
the template items and Download as Zafiro file), and the header's
**Publish** button (the old "Export" button; an icon on phones) opens
the Publish tab. "Save" in the header always means the visual itself;
saving a picture of it is one of the other ways to save. Whether the
visual is already published no longer picks the tab. The dialog
closes on its ×, on Escape, or on a click anywhere outside the popup.

**One figure, on both tabs.** Each tab opens with the same block,
always visible and in the same place on both: Width / Height / Units /
Lock aspect ratio (+ Include data table while the visual has a table
on), then the tab's own controls on the same row (Save image adds
Format and Resolution), over a live preview of the embed laid out at that size, with drag handles on its
edges and corner. That figure is what a download captures AND what a
publish captures and sizes its iframe to — resizing in the dialog is
how users see how it all fits. The size is seeded on open (fixed
canvas size → the size this visual was last exported or published at
→ the editor's on-screen chart → the default), remembered per visual
on every successful download or publish, and shared by both tabs.
Aesthetics → Canvas size is never required: it only seeds.

On **Publish**, under the preview (where Save image has its
button, so the controls and the preview stay put when switching
tabs), sits the state of the chart's published link. A chart has ONE
published link: whether it shows the latest data or is pinned to a
version is a SETTING of that link, changed in place by Republish with
the same URLs — never a second link (`lib/embedInstances.ts`). The
state line reads "Not published yet" (with one sentence on what
publishing does), or "Published · latest data · Nov 10, 2:45 PM" /
"Published · pinned to v2, Nov 9 · Nov 10, 2:45 PM" — the link's own
setting and when it was last published — with **Publish** /
**Republish** beside it and, once published, a quiet **Unpublish**
link that asks twice. Then a collapsed **Data version settings** purple
option panel (purple header and chevron, like the sidebar's) holds
**Data** (the link's setting, below; one line per option) and, once
something is published, **Updates**: "Republish automatically whenever
I save (this browser only)". Then, once published, **Get a link for**
— the sidebar's purple segmented toggle, **Slides & documents**
(default) or **Web page**, showing one at a time: the SVG and PNG
picture links (see "Linked pictures"), or the `<iframe>` snippet, the
**Legend as a separate iframe** checkbox under it ("(takes effect on
republish)"), the legend's own snippet after that once a split publish
exists, and **Open published page in new tab**. The Zafiro bundle download and
the template items live in the editor's **Save** menu, not here: the
menu's **Download as Zafiro file (.json)** writes this one
visualization (with its data set, folder chain and custom theme) as a
library bundle immediately, the same file the library page's bulk
**Download** produces and Settings → Sharing imports, named after the
*saved* visual.

**The link's data setting.** The tab opens on the published link with
ITS OWN setting (`currentPublishedLinksAtom`, `managedPublishedLink`).
The **Data** radio offers *Latest at publish* ("each republish takes
the data this visualization is drawing": the version the visual draws
from its own list, `visualVersionId`, never a version another visual
added to the data set); the link's own pin, while that is not the
version drawn ("Pinned to v1 of 3, Nov 9, 2026 · note — republishing
keeps this data"); and "Pin to current version (v2 of 3, Nov 9, 2026 ·
note) — republishing keeps this data" (named as the link's own pin
when that IS the version drawn). Versions are named by their place in
the visualization's own list, with upload date and note; one the
visualization has taken off its list, but the data set keeps, reads "a
version this visualization no longer holds" and is still a valid pin
(its snapshot keeps working and a republish re-snapshots it); one the
data set no longer has reads "a deleted version". Before the first
publish the choice is the first publish's, starting on Latest. On a
published link a different choice is STAGED, not applied: the state
line then says what Republish will do — "Published · latest data ·
Republish to pin it to v2, Nov 9", or "Published · pinned to v1, Nov 9
· Republish to switch to the data this visualization is drawing" — and
Republish publishes the SAME link with the new setting
(`usePublishEmbed` with the link's `instanceId`;
`recordEmbedPublishOn` sets its pin in place), so its id, its
`publishId` and every public URL stay.

Visuals published before one link per chart may have several published
links (a latest one and pinned ones), each with live URLs; all are
kept, each republishable on its own, and two may share a pin. For such
a visual the tab shows a chooser above the state line — "This
visualization has 2 published links", one radio per link ("Latest data
· published Nov 10, 2:45 PM", "Pinned to v1, Nov 9 · published …"),
oldest first (`publishedLinksOf`) — and manages the one picked (to
start, the one the header's pinned-copy note named, below, else the one
published most recently).

**A pin the chart no longer draws.** When the link is pinned to a
version other than the one the visual draws (`pinMismatchOf`, over the
editor's draft list and pick), the published copy keeps showing its
pin — nothing but the user moves a pin — so a purple note under the
state line says so: "This visualization now draws v3. The published
copy still shows v1 because it is pinned." ("… still shows a version
this visualization no longer holds because it is pinned."; for a pin the
data set no longer stores, "… The published copy is pinned to a version
that is no longer in the data set: it keeps showing that data, but
can't be republished on that pin."). It offers **Keep v1 published**
("Keep that version published"; "Keep the published copy as it is"
for a deleted pin), which quiets the note, and **Move the pin to v3**,
which republishes the same link pinned to the version drawn, same URLs.
"Keep" is remembered per link on this browser only
(`keptPublishedPinsAtom`, device-local), for that pair of pinned and
drawn versions: the note comes back once either changes. The note hides
while a change is staged (the state line already says what Republish
will do). The mismatch is stated wherever publish state is shown: the
header's republish status slot (shown while the visual is published, in
server mode) adds a quiet underlined note,
"Published copy is pinned to v1" ("Published copies are pinned to v1,
v2" for several; "an unlisted version" / "a deleted version" for a pin
the visual doesn't list / the data set no longer has), until "Keep" is
answered, and clicking it opens the Publish tab on that link
(`exportModalAtom`, shared by `EditorActions` and `SaveBar`); the
library's Pin State column reads "Published · chart draws v3" for such
a pinned link (`drawnVersionLabel`, `lib/landingRows.ts`), whatever was
answered.

**The snippet.** The web page snippet is an `<iframe>` pointing at the
published page (`<VIS_PUBLISH_BASE_URL>/embeds/<publishId>/index.html`,
or `chart.html` and `legend.html` for a split publish). The **Legend
as a separate iframe** checkbox splits the next publish into two pages
— chart and legend, each with its own snippet — so the legend can be
placed independently in the host page; it starts on the link's
published parts, so a link published split opens checked. The combined
iframe takes the figure's size; the split chart / legend iframes
measure the live on-screen plot area and legend subtree (fixed
fallbacks when a piece can't be measured). The snippets are editable
textareas: hand edits survive until the link is republished (or another
link is picked). When the visual has a data table (§10b) it renders
under the chart in the embed (in the chart part of a split embed), as
the embed's Data tab when placed in a tab, or off screen when placed
for screen readers only. The snippet carries `loading="lazy"`, so a
browser loads an embed only as the reader scrolls near it. Snippets
exist only for a published link, and copying one marks the link
exported (`markEmbedExported`, its `lastExportedAt`). The library's
Data set column shows each link's pinned version and when its snippet
was last exported: the version is numbered by its place in the
visualization's own list ("v2"), one the visualization has since taken
off its list reads "unlisted version", and only one the data set no
longer has reads "v? (deleted)".

The in-app embed page (`/embed/<visualId>`, which the dialog's preview,
the off-screen publish capture, thumbnail capture and the export mode
below use) is not the published page:
with no `?v=` it draws exactly what the visual draws (its saved pick),
and a `?v=` the visual doesn't list, but the data set still keeps,
joins its list for that render only. Nothing on the embed page is ever
saved.

**Publishing and republishing.** Publishing is explicit and server-mode
only (a browser-local session has nowhere public to publish to, and the
tab says so). **Publish** writes the link's public files and
becomes **Republish** once the link has them: same URLs, fresh snapshot
of the saved visual, with the staged data setting if there is one. A
link set to latest publishes the version the saved
visual draws: its own pick from its own list (`visualVersionId`), not the
data set's latest, which may be another visual's. A visual that holds
none of its data set's versions publishes nothing: the publish is
refused before any request with "This visualization's data versions
were deleted. Add a version from the data library or upload one."
(§2.4b, rule 4). A published page is PUBLIC, so it holds only what
the chart is drawn from — the visual's name and settings, the columns
and rows of the one data version it draws, the theme's style values and
the fonts its text uses — picked field by field from a fixed list
(`server/src/publicEmbed.ts`). It never holds who saved the visual, its
folder, the library's ids for the visual / data set / version / theme,
file names, timestamps or thumbnails; the server refuses a publish
carrying any field off the list (400), and the startup pass rewrites
older pages to the same list. Of the data's COLUMNS, a publish carries
only the ones the chart shows — drawn, labelled, used by a rule,
listed in its data table, or readable on hover — and
the per-variable settings of the others (type, order, level lists) are
left out with them. The default tooltip lists every column of the
hovered row, so a chart with the default tooltip publishes every
column; unchecking a variable under Tooltip takes it out of the
published data, as does anything else that stops showing it. A
reshape or a derived variable that the visual still applies live is
worked out at publish, so the page holds results, not recipes: the
finished table, with no formula, no reshape settings, and no column
that only fed them (a "Pass" made from Score is published without
Score, unless the chart shows Score too). A data
table set to All variables publishes every column too. Under the
Publish button the tab says which: "Published columns: … Not
published: …", or that every column is published and why. A tree or
flow diagram left on Auto keeps the child / target column it finds.
Embeds published earlier keep the columns they went out with until
republished. Of the data's ROWS, a chart that ADDS UP a measure — bars
that sum a quantitative Length, pies, areas — publishes its totals, not
the rows behind them (`lib/embedAggregate.ts`): one row per mark (per
bar segment, wedge, or area point in each panel), with the measure
already added up, which the embed draws exactly as the editor draws
the rows. A column on a channel, or named by any setting other than
the tooltip, is a key: rows merge only where every key agrees. A
column that only the hover shows keeps the value from the first row
behind the mark, which is the value the hover prints; unchecking it
under Tooltip takes it out altogether. A measure cell that isn't a
clean number (blank, text) is never folded into a total. Everything
else publishes its rows as before, and the tab says why when a sum
chart does: a bar chart that COUNTS rows and a histogram, a bar + line
combo (the line reads rows), a setting that reads the measure row by
row (a `{Sales} > 5` rule, a color that varies by the measure), a
label that adds up a second column, a measure that is also a
grouping, and an area chart whose hover lists the measure (a layer's
hover prints its first row's value, which would turn into a total;
unchecking the measure under Tooltip lets it publish totals). Chart
types that draw from rows (scatter, lines, box / violin, tiles, maps,
trees, flows) are untouched. Under the columns line the tab says
"Published as totals, not rows: … N rows are published in place of
M", or "The rows are published as they are, not as totals: (reason)".
One stated difference from the editor: the data table's note counts
"the underlying data" as the rows the page holds, so a totals publish
reports the collapsed count. A published page holds the chart's own data and
settings; the charting app itself is shared — files under `runtime/`
on the publish host, named by a hash of their contents, never changed
or deleted once written — so a browser downloads it once for all the
embeds on a site. A page published before that (one carrying its own
copy of the app) is converted in place when the server starts, onto
the same app it was published with, so it looks the same; one that
can't be converted is left as it is and keeps working. Web embeds and the PowerPoint add-in only ever see
PUBLISHED content, so after an edit the user pushes it out again — and
a visual published before one link per chart can have several links,
each its own publish. Two shortcuts cover that. Whenever the open
visual is published (server mode only), the header's Publish button
becomes a split button: its arrow ("More ways to publish") opens a
menu whose **Republish** item republishes EVERY published link of the
visual in one click — each by its own id, with its own pin and its own
combined / split choice, URLs unchanged; a pinned link stays on its
pin whatever the visual draws now (`store/republishVisual.ts`: only the
user moves a pin, from the Publish tab). The header's status slot (left of the
action group) reads "Publishing…" while it runs and then
"Republished · 9:25 AM" (or the first error, if a link failed; a later
success clears it), followed by the pinned-copy note when one applies
(above). Links publish one after another,
never at once, because each publish captures the on-screen figure for
its picture. Clicks that land mid-run never stack: a run that is asked
again finishes and goes once more, so a burst ends with exactly one
up-to-date publish. Once the visual has a published link, the Publish
tab's Data version settings add **Updates**: "Republish automatically
whenever I save (this browser only)", for the visual (whichever link
the tab manages): every autosave this user makes then republishes EVERY
published link of the visual, each on its own pin, through the same
coalesced run. It is PER USER and PER VISUAL, and it lives on this
browser (device-local), never on the shared embed instances, as the
label says. Purging a visual drops its entry. Two badges make the setting
visible: the editor header wears a small purple "Republishes on
save" chip in its republish status slot (same chip as the library's
Template chip), and the library's Pin State column appends " · auto"
to every published link of such a visual — "Published · latest ·
auto"; "auto", not "live", because "live" already names the
latest-version link there. A failed autosave republish never breaks
the save — the error shows in the header's republish status slot.

**Linked pictures.** Every publish also captures the figure and
uploads it twice beside the HTML. The capture source is an embed laid
out at the dialog's figure size: the dialog's own preview when the
publish is clicked there, else — the Publish menu's Republish, "Republish on
every save" — an embed booted off-screen at the visual's remembered
size (`lib/offscreenEmbed.ts`), so every path publishes the same
figure: a PNG at 2 raster px per CSS px, stamped with that resolution so
a slide places it at true size, and a portable SVG of the same figure
for anything that keeps vectors sharp when zoomed or printed (slides,
PDF, print). Both URLs are stable per published link —
`…/embeds/<publishId>/image.png` and `image.svg`, kept when the link's
data setting changes — and both are replaced on every republish, so a
link pasted into a deck shows the current chart. The Publish tab's Slides & documents view lists the SVG
link above the PNG, each with a Copy button. Either upload may fail without
failing the publish (the embed is already live); the block then says
"Picture didn't publish. Republish to retry." for that format, with
the reason underneath when this session saw it fail (for example "No
figure on screen to capture — publish from the editor."). The vector
upload is gated server-side to the export pipeline's own plain SVG:
anything that scripts, fetches or isn't an SVG document is refused,
because the publish host serves the file as a document.

**Editing a published visual is flagged by a frame.** The landing
page's Pin State column reports publish reality per link: one set to
latest reads "Published · behind" when the visual now draws a different
version than the one published (a version another visual added to the
same data set never makes it behind), a pinned one "Published · chart
draws v3" when the visual draws another version than its pin (above),
and "Published · pin deleted" once the data set no longer has the
pinned version; in the
editor, while the open visual has at least one PUBLISHED instance (a
publish record with live urls — a row a copied snippet left from before
publishing existed does not count, its urls are dead), the chart viewport wears a 4 px purple
frame as the reminder that edits here reach embedded content. (The
header's "Republishes on save" chip covers the more immediate case.)
There is deliberately no notice on opening the visual: it fired
before anything had changed and interrupted every visit. The frame
costs no layout (an inset shadow, not a border) so it can't shift the
export/embed size defaults measured off the viewport.

**Save image** saves the figure block's preview as **PNG**,
**JPEG**, **SVG**, or **PDF** (the button reads "Download PNG" and so
on), with **Format** and, for raster formats, **Resolution** after the
shared size controls, and the export size ("Exports at W × H px", or
"Vector — sharp at any size" for SVG) as the second line of the
preview caption, so the caption is two lines on both tabs and the
preview never moves:

- **Include data table** — shown only while the visual has a data
  table on; adds the table under the chart (§10b).

- **Save as** — the Save button opens the browser's own Save-as
  dialog where the browser has one (File System Access API: Chrome,
  Edge), so the user names the file and picks the folder; the
  browser remembers the folder last used for an image export. The
  dialog is requested FIRST, in the click, because the capture can
  take seconds and the browser refuses to open a picker once the
  click's activation has expired. Cancelling the dialog exports
  nothing (no error) and leaves the modal open. Once the file is
  written the Export modal closes itself; a failed capture keeps it
  open with the error shown so the user can retry. Browsers without the dialog (Safari, Firefox)
  get a plain download into the downloads folder. Either way the
  suggested filename is the saved visual's name slugified the same
  way the JSON bundle download is (`sanitizeVisualFilename`), never
  its id. The two-step pick / write helper lives in
  `lib/saveFile.ts`.
- **Size** — Width / Height inputs plus a **Units** picker of
  `px` / `in` / `cm`. The unit is display-only: sizes are stored,
  dragged, and exported in px, and the picker just converts what the
  inputs show at the CSS-standard 96 px/inch. The chosen unit persists
  (`exportUnitAtom`), so it's the default for the next export. Both
  dimensions clamp to 50–4096 px (the same bounds the drag-resize
  handles on the preview enforce), and a **Lock aspect ratio**
  checkbox derives one from the other. The size a visual was last
  successfully exported at is remembered and restored on reopen;
  with none saved, the export seeds from the editor's CURRENT
  on-screen chart size so absolute-pixel title offsets export where
  the user placed them.
- **Resolution** (raster formats only — SVG is vector) — a 1×–4×
  multiplier, silently clamped down when width × ratio would exceed
  the browser's canvas limits.
- **DPI stamping** — PNG and JPEG files are stamped with their true
  resolution (96 × the multiplier) by `lib/imageDpi.ts` before
  download. Without the stamp, physical-size consumers (PowerPoint,
  Word, print layouts) guess a DPI and a 2× export lands at double
  size and gets shrunk to fit; with it, a chart exported at "6.5 in"
  inserts at 6.5 inches. PDF export takes the same route — rasterize,
  then wrap in a one-page PDF whose MediaBox is the px size converted
  to points at 96 dpi.
- **Capture timing** — the preview iframe is a cold-booting embed app,
  so the exporter waits for webfonts to settle, every panel to be
  sized, and the serialized markup to stay byte-identical across
  three consecutive polls before capturing. Grabbing the first sized
  frame would serialize a fallback-font layout whose spacing differs
  from the settled editor render.

This is the other half of the points convention in §7: physical export
sizing + DPI stamping is what makes a size-12 label land as true 12pt
in the destination document.

**Export mode (scripts, no dialog).** `/embed/<id>?export=png|jpeg|svg|pdf`
runs the same pipeline (`lib/exportImage.ts`, `renderExport`) on the
embed page's own document, with no one at the dialog. Optional `width` /
`height` (CSS px) and `ratio` (1× = 96 dpi) clamp exactly as the dialog
clamps; absent, the size is the visual's fixed canvas size, else
650×400, at 4×; `v` pins a dataset version as for any embed. (Absent, the version the
visual draws; one it doesn't list joins its list for that render only.) The chart
lays out at that size with the data table off, and when the capture
settles the page appends `<pre id="export-result">` holding the file as
base64, with `data-mime`, `data-bytes`, `data-width`, `data-height`,
`data-pixel-ratio` and `data-ms`. An unknown format, a missing visual or
version, or a failed capture appends `<pre id="export-error">` with the
message instead. Nothing is saved or uploaded; without `export` the
embed page behaves exactly as before.

**Edits through the API.** A chart written by a program (an MCP
client or a script, over the same per-item routes the editor uses) is a saved visual like any other, but it is not an
editor autosave: it does not republish any published link, "Republish on
every save" does not see it, and the published-visual edit gate is not
asked. A published chart changed through the API shows the change in the
editor and at its embed URL only after someone republishes it there.

**Chart types through the API.** A spec (`lib/chartSpec.ts`) can make
every chart type the Quick Start bar makes: it names a family, a
variation (by its Quick Start name, which implies the family), or both,
and the result is what that variation's scaffold makes over the spec's
own field picks. Maps find their geography the way the Map icon does
(`detectGeoFields`, from the data set's rows): a Choropleth or Bubble
map puts the region column on `connection` (the one the spec names,
which must join US states, counties or countries, else the first column
found) and sets the geographic coord system at that column's level; a
Dot map puts the detected longitude / latitude on `x` / `y`. A region
column whose values join nothing is refused with the value forms
expected, unless the spec's settings pin `mapConfig.geographyLevel` (the
way to name a ZIP / ZCTA column). Sankey and chord diagrams take the
source on `connection` and the value on `area`; their target column
resolves from the data as the renderer resolves it, and a flow with no
target is refused. An edit naming a variation re-shapes the chart as
that variation's scaffold over its current encodings (stacking, fills,
tree / flow layout, overlays, map coord system), keeping titles, legend,
data labels, annotations, theme, the hue colors and the line's styling;
one the encodings can't make (a line chart without a series field on
`connection`, a choropleth with `x` still mapped) is refused naming what
it needs. A family alone on an edit is only checked, not applied.

**Summarised data through the API.** The interval readings (§3.4,
"Already summarised data") are variations like any other, with names a
program asks for: "Box plot from summary values", "Points with error
bars", "Line with band", "Candlestick", "OHLC", "Range bars", "Dumbbell
from two columns", and each one's horizontal or vertical twin. The
vocabulary lists them with an `interval` entry saying which summaries
each finds, in priority order, and where it puts them (`category`,
`center` or the axis it leaves `empty`, a `series` on `connection`,
its `drawAs` and `hue`). They read the data set's rows (`specReadsRows`)
and are placed the way the Quickstart bar places them
(`placeIntervals`, through `detectIntervalSummaries`): the channels the
spec maps win, a mapped center picks the summary around it, and the
rest is placed from the data with a note naming what was found
(`"x" maps "service_line", "y" maps "los_median"; the intervals are
los_q1 → los_q3 (box), los_min → los_max (whiskers), found from the
columns' names and values`; a summary from the values alone says "found
from the columns' values alone (they keep one order on every row)").
Intervals the spec SENDS — From / To pairs
in `settings.channelConfigs.interval.pairs`, or one ± variable on
`interval` — win over the rows, which then aren't needed. With no rows
and nothing sent, or rows that hold no summary the reading draws, the
spec is refused saying what was looked for; so is a reading whose Draw
as the intervals can't take (an OHLC with one pair). A family alone
picks its first reading the mapped positions fit (`{"family":
"errorBars", "encodings": {"y": "service_line"}}` is the horizontal
one); the Violin / box and Dumbbell families named alone stay ordinary
unless the spec maps an interval. An edit naming a reading keeps the
intervals the chart holds and draws them its way (its Draw as, or the
untouched default), placing a summary from the rows only when it holds
none; an edit naming an ordinary variation keeps the intervals as
before.

**Derived variables through the API.** A spec's encoding names a field;
`hue`, `outlineHue`, `opacity`, `area`, `shape`, `saturation` or
`brightness` may instead take the structured marker
`{"measureSource": "intervalEnds"}` — Interval ends (§3.3) — which goes
through the shelf's own pick (`withIntervalEndsPicked`: the marker
stored, a color's scale made categorical). Any other channel, or any
other marker, is refused. The point outline's own parts take it in
settings — `channelConfigs.opacitySlots.border.measureSource`,
`saturationSlots.outline.measureSource`,
`brightnessSlots.outline.measureSource`,
`shape.outlineWidthMeasureSource` — through the panels' own pick
(`withIntervalEndsPartPicked`: the field cleared, the menu's seeds); a
field sent to a part holding it replaces it, and the marker on any
other slot is refused. Its per-level picks are ordinary settings keyed
by the variable's name (`channelConfigs.hue.colors`,
`outlineHue.colors`, `opacity.overrides`, `shape.overrides`,
`area.overrides`, the slots' own overrides,
`shape.outlineWidthByValue`). A pick made while no Segment draws is
kept, with a note that it changes nothing until one does. A re-shape
by variation keeps a pick the same edit names; otherwise it scaffolds
fresh encodings, as the Quick Start bar does.

**One part's settings through the API.** A settings patch
(`lib/applySettings.ts`, with the panel behaviors in
`lib/settingEffects.ts`) treats one PART of the marks the way its menu
does. The four per-part maps (`channelConfigs.colorSlots`,
`opacitySlots`, `saturationSlots`, `brightnessSlots`: `PER_PART_MAPS`)
are sparse, and a part with no entry is on Auto:

- Only a part the patch names is stored. It starts from what its menu
  shows (a body following the Color variable keeps its "Vary by" and
  palette), and a color that says no more than Auto is stored as unset.
- `null` for a part removes its entry, which puts it back on Auto.
- A new "Vary by" (`field`) seeds what the menu seeds: the theme's
  palette or gradient for a color (the fill palette for a body), the
  scale for an opacity, the theme's range for a saturation or brightness,
  and one thickness per level for `shape.outlineWidthField`. A patch
  that brings its own palette, scale or range keeps it, and one that only
  restates the variable changes nothing.
- A thickness keeps to its box's range (`lib/thicknessRanges.ts`, the
  numbers the Size menu's boxes read) and a level to its slider's 0 to 1.
- Color mapped by an edit on an area that is already filled gives its
  bodies the theme's fill palette, as the encoding shelf does at the pick
  (`lib/chartSpecPicks.ts`).

A program that makes charts (an MCP client, a script) lives outside
this repo and builds on this code at a pinned commit, so a change to
any of this reaches it only when it is rebuilt on a newer commit
(README, "Programs and MCP clients").

### Single-file distribution & library bundles

`pnpm build` emits ONE self-contained `dist/index.html` (JS + CSS
inlined, unminified so checked-in diffs stay reviewable) meant to be
shared by email/chat and opened straight from disk. Under `file://`
the router switches to hash-based URLs (`index.html#/editor/new`);
served over http(s) it keeps clean paths. The header shows a version
chip (`v1.10`, `v1.11`, …: package.json's major.minor via a
compile-time define; a pre-commit hook steps the minor on every
commit) whose tooltip is the build timestamp, so any shared copy
self-identifies.

**Bundle your library as JSON** (Settings → Sharing → "Download
bundle") serializes the whole library — visuals with previews, their
data sets, the folder tree, custom themes — into one
`library-bundle.json`. It is a backup, a share artifact, and a build
seed, all the same file. The ephemeral sandbox examples (below) are
NOT included — a backup is the user's own work; adopted examples are
the user's and export like anything else. (The library page's
per-visual Download, by contrast, happily bundles a sandbox example
the user explicitly selected.)

**Import a bundle** (same page) reads one back in, always
ADDITIVELY — an import can never replace or overwrite work already
in the library:

- **Folders** match existing ones by full path (the chain of names
  from the root), so a shared "Q3 ▸ Drafts" lands in the recipient's
  own "Q3 ▸ Drafts" rather than a second copy; anything unmatched is
  created under the resolved parent, nesting intact. An import can
  name a **destination folder** (the header's import does; see
  below): then whatever would have landed at the root — a visual
  with no folder, the top of an incoming chain — lands in that folder
  instead, and the path matching runs beneath it (an incoming
  "Drafts" imported into "Q3" matches "Q3 ▸ Drafts", not a root-level
  "Drafts"). The Sharing page's import names none, so it lands at the
  root as before.
- **Visuals** are always added. An incoming id survives when it's
  free locally (restoring your own backup into an empty library keeps
  stable ids) and takes a fresh one on collision. Importing the same
  bundle twice therefore yields duplicate visuals — accepted, because
  the alternative is silently overwriting the user's edits.
- **Data sets** dedupe byte-identically against the store (same rule
  as upload dedup), so re-shared data never multiplies; visuals
  repoint to whichever copy won, version pin included. An incoming data
  set whose id is taken gets a fresh one; a stored data set is never
  changed. The store is read for this through `adapter.snapshot.datasets`,
  which changes nothing a later save is compared against, and only the
  data sets the import ADDS go into memory: the stored ones it read
  carry no tag and must not become copies this tab edits from (§2.4b,
  rule 5). The library's per-visual Download reads through `snapshot`
  for the same reason.
- **Themes** merge by id: an id the recipient already has is skipped,
  never overwritten. System themes are ignored — every build ships
  them. The starred default theme is adopted only when the recipient
  has never picked one.
- A bad file is rejected up front and changes nothing, and the user
  is told every problem found (one per line, so a hand-written file can
  be fixed in one pass). Rejected: a missing, empty or unsafe id on any
  visual, folder, data set, version or theme (the server's own id rule:
  1–128 characters of letters, digits, `_` and `-`); a visual whose
  `datasetId`, `createdAtVersionId` or `folderId` doesn't resolve INSIDE
  the file; a folder whose `parentId` doesn't; a data set whose
  `latestVersionId` names no version of its own, whose key and `id`
  differ, with no versions, with a variable of unknown type, or with a
  row cell that isn't a string. The visuals' config blobs (encodings,
  channel configs, labels) are not validated — older bundles
  legitimately lack keys there, and the load-time migrations fill them.
- The merge is pure; the caller lands the result through the Jotai
  atoms, so the library updates without a reload and, in server mode,
  the diffing HTTP adapter transmits only the imported items. The
  import AWAITS those writes before reporting success: a storage
  failure (a server rejecting a PUT) is reported as such, with a
  prompt to reload, rather than as "Imported N visualizations" over
  work that will be gone on the next load.

The same import is also reachable from anywhere: the header's **New
visualization** control is a split button. Its main segment starts a
new visualization on a clean slate (no data set bound, at the root);
its arrow segment opens a menu — in the editor with a data set bound,
**New with this data set** (keeps the data, clears encodings and
styling) and **New with a new data set** (a clean slate, like the
main segment), and everywhere **Import from JSON…**, which opens the
file picker for a bundle or a single visual's "Download as Zafiro file" (the same
format) and runs exactly the merge above (`store/importBundle.ts`,
shared with the Sharing page).

Each menu item first asks **what to call the result and where it
should go**: a name box above the same destination-folder picker Move
and Duplicate use, pre-set to the open visual's folder in the editor
or to the folder being browsed on the library page (root otherwise).
For the two "New…" items the box starts with the name the visual
would otherwise get — "Untitled" (`UNTITLED_VISUAL_NAME`), selected
whole so typing replaces it — and refuses a TYPED name another live
visual already has: the same rule as the Save button, and the only
place the rule can be applied before autosave would file the
collision; a name in the Trash is free. The untouched default is let
through even beside an existing "Untitled", exactly as the editor's
reset + autosave would have filed it. Name and folder ride the route
as `/editor/new?name=…&folderId=…` (the default name stays off the
URL; the reset produces it); the name seeds the draft title and the
folder is held in a draft atom (`newVisualFolderIdAtom`)
that only the FIRST save reads — after that the stored visual's folder
is the truth, so a Move in the library is never undone by a later
autosave; a folder deleted between the pick and the save means the
root, never a dangling id. Until that first save the editor's folder
breadcrumbs already show the pick. For the import, the file is chosen
first (the native picker has no room for a question) and the dialog
follows once there is something to place: the name box appears only
when the file holds exactly ONE visual (a single "Download as Zafiro file"),
seeded with that visual's name — a library bundle has nothing to call
by one name — and a clash there only warns, since an import may
duplicate by design. Both answers go to the merge as described above.
The folder list appears only when the library has folders, and when
the dialog would have nothing to ask at all (a multi-visual file into
a folderless library) it is skipped; the main segment never asks.
Because the header has no status
line, an import's result is acknowledged in a modal ("Import
complete" / "Import failed"), which away from the library also offers
**Open library** to go look at what landed. The Settings pages hide
the control (configuring the tool, not making charts), so there the
Sharing page's own button remains the way in.

The same file also ships **bundled examples**: renamed to
`src/seed/examples.json` (the public seed) or the gitignored
`examples.local.json` (a private library for internally shared
builds) and rebuilt, it puts a populated library in front of a
first-run user. The public seed is the Stock Examples shelf in EVERY
build, so a build with a private library shows the same examples the
public site does; the private library comes in alongside it, never in
its place. How each lands:

- **Public seed — an ephemeral sandbox, browser-local and server mode
  alike.** The examples are overlaid in memory at boot and never
  written to storage (`lib/exampleOverlay.ts`; in server mode the HTTP
  storage adapter is the seam, so every account on a server sees them
  and none can save over the shipped ones). They appear in the library, open, edit,
  re-theme, move between folders and delete exactly like real work —
  and every bit of that is session-only: a reload brings the shipped
  examples back precisely as shipped. Seed rows are recognized by an
  id set derived from the bundle (nothing is flagged onto the objects
  themselves): the storage layer merges them into the visuals /
  folders / datasets reads and strips them out of the matching
  writes, so editing one dirties memory alone. Their thumbnails come
  from the bundle too, never from the thumbnail side-table. The
  user's own work is untouched by any of this and persists exactly as
  it always has.
  - **The shipped folder is a fixed shelf.** The bundle's folder
    ("Stock Examples") is pinned to the bottom of the library's folder
    tree regardless of name or hand-placed order, drawn in plain
    heading ink rather than the brand purple of user folders, and is
    read-only as a folder: no rename (double-click or menu), no drag,
    no reorder, no subfolder, no delete, and user folders can't be
    nested inside it or ordered against it. Its contents are ordinary
    rows — the examples open, edit and move out like anything else,
    and a visual can still be dropped into it. Identity is the PUBLIC
    seed's folder-id set, registered at boot whichever seed the build
    loaded (`lib/stockFolders.ts`), so a private library that shares
    the id and a library that holds the folder durably get the same
    pin — and the same name: the folder is read under the public
    seed's name at every folder load, whatever a library stored it
    as, and re-persists under it on its next save.
  - **The shelf's eye hides the examples from "All visualizations".**
    The shelf's top row carries one icon button, an eye ("Hide from All
    visualizations" / "Show in All visualizations"). Closed, "All
    visualizations" (grid, table, its search and data set filter) leaves
    out every visual in a stock folder or a folder under one, so a small
    library isn't buried under the examples. Nothing else changes: the
    shelf and its rows stay in the tree, and selecting the shelf (or a
    folder under it) lists the examples as ever. The eye shows on hover
    like other row buttons, and all the time (crossed out) while closed.
    Clicking it selects nothing. The setting is the person's own,
    device-local (`libraryStockHiddenAtom`), shared across tabs; default
    is shown. The Data tab's Stock Data Sets shelf has the same eye
    (`StockEyeButton`) with a setting of its own (§2.4a "Stock Data
    Sets").
  - **The examples bring no themes.** Every stock example is on
    System (Light) or System (Dark), and the public seed's `themes`
    list is empty, so an account's theme list starts as exactly the
    two built-in themes. A bundle download carries its author's
    custom themes; they come out before the file is committed as the
    public seed (`lib/publicSeed.test.ts` fails until they do).
  - **Copies are real work.** Duplicating an example (or otherwise
    saving something of your own that points at one) persists in
    full, so whatever it still references in the overlay — its data
    set, its theme, the folder it sits in, and that folder's parent
    chain — is *promoted* into durable storage at that moment.
    Without it the copy would dangle on the next reload, when the
    overlay no longer supplies them.
  - **A library seeded by the older behaviour keeps one copy.** Any
    bundled row whose id is already in storage is adopted at install:
    never overlaid, never stripped, simply the user's. Under the new
    semantics examples someone deleted long ago do come back — the
    sandbox is permanent — but never as a second copy. In server mode
    the server's rows aren't known before first paint, so adoption
    happens as each collection loads, and every write that consults
    the adopted set (and every read of a seed dataset) first waits for
    the folders, themes and dataset-index loads — a copy made in the
    first second must never PUT pristine bundle rows over a library's
    own, possibly edited, copies.
- **Private library — persisted once, in addition.** It lands in its
  own folders, next to the shelf (a folder it shares with the shelf's
  id is adopted by the overlay as the user's own). Writes go through the
  storage adapter, so in server mode a self-hosted library gets the private
  examples in SQL and backed up with everything else. A library that
  already has visuals is never touched, and a recipient who deletes
  the examples stays clean (an applied-seed marker keyed on the
  export timestamp prevents re-seeding until a genuinely new export
  ships).

Either way, bundles exported before the 2026-08 px→pt font switch get
the same font-size reset a stored library gets on migration. The
checked-in public seed may be empty, which makes both paths a no-op.

---

## 15. Worth flagging (places to question)

These are intentional design decisions worth pinning explicitly:

1. **Area-mode opt-in via `length`** — `x + y + connection` produces a
   line chart, not an area. Adding hue to color lines doesn't promote
   to area. The Connection panel's "Area" toggle is the escape hatch
   (it does the y→length swap behind the scenes).
2. **Hue stack mode default is "stack"** — for bars and areas with
   hue. Scatter ignores it. Switching line → area also forces stack.
3. **Default pattern on points in line charts** — when pattern field
   is mapped in a line chart, point fill defaults to "None"; user
   opts in per-category via the Point-fill swatches. Lines auto-cycle
   dash styles regardless. The same rule follows the connection field
   into areas: a line chart converted to areas keeps its connection
   mapping, so its layer fills also stay clean until per-category
   patterns are explicitly picked (matching the Pattern panel's
   compound form).
4. **DASH_CYCLE is 3 entries** (`dashed`, `dotted`, `dash-dot`); the
   "None" button maps to solid. Custom dash patterns extend this via
   the "+" chip's text input on every dash row (per-category, the
   no-variable default row, and the regression line).
5. **Tooltip Fields list always shows every dataset field** — mapped
   or not. Aggregating modes show aggregated values for mapped
   fields.
6. **Title position offset auto-grow is asymmetric** — moving toward
   the plot, no adjustment. Moving away from the plot, canvas adjusts
   so both stay in view (§6.4).
7. **Data label right margin auto-grows** when labels extend past the
   plot edge, but no auto-grow for left, top, or bottom (the y-tick
   label / y-title spacing IS computed within the existing margin;
   the canvas just doesn't expand for that).
8. **Pie modes suppress the unused axis's shared title** so a stale
   axis title from a previous chart configuration doesn't surface on
   pies-y, etc.
9. **Per-channel stack/group/overlay composition** — every mapped
   color-like channel carries its own `stackMode` and hosts its own
   toggle (labeled "Layout" when 2+ stack channels are mapped,
   "Stacking" when one is). Precedence — hue > pattern > brightness >
   opacity > saturation — no longer picks a single winning mode; it
   orders the nesting: `group`-mode channels subdivide the category
   band outer→inner, `stack`/`overlay`-mode channels compose on the
   measure axis within each leaf. A newly-mapped inner channel
   defaults to `stack`, so adding pattern to a color-grouped chart
   yields grouped-by-color / stacked-by-pattern.
10. **Change indicators compare live, from a single source** — the row
    dot, subsection dot, and bold-purple control label (§4.6) all
    compare the current config against the same theme-derived defaults,
    so the three levels can't disagree. "Default" tracks the *active*
    theme, not the value at chart creation, so re-theming re-evaluates
    every indicator. Adding an encoding never dots; only customizing a
    control does. The one deliberate gap is the shared font-editor's
    internal fields, which roll up to their section's dot rather than
    bolding individually.
11. **Categorical spacing distributes evenly per panel** — categories
    space at `panel width / N` with half-step edge margins (d3's
    `padding(0.5)`) on EVERY axis, faceted or not, shared or not; the
    step stretches and scrunches with the panel, two categories sit at
    the quarter points, and a lone category sits centered. When labels
    crowd they auto-tilt, and the chart scrolls only when "Allow
    scrolling" is on in Aesthetics. The earlier faceted first/last-tick
    pixel anchoring (fixed 12px inset on shared axes) was removed
    2026-07-08: it squished the first tick against the axis spine and
    left one-category panels uncentered, and the cross-panel alignment
    it bought already holds under `padding(0.5)` because panels sharing
    an axis have identical domains and identical panel widths (the
    solver keeps column widths / row heights uniform). The scale
    option that drove the anchoring is gone too; `makePositionScale`
    takes no spacing options.

---

## 16. Code-audit goals

Once this doc is finalized, the audit should produce a report covering:

- **Drift**: places where the code's actual behavior diverges from
  what this doc describes.
- **Redundancy**: same logic in multiple files / paths that could be
  centralized.
- **Regression risk**: tests pinning contradictory behaviors;
  features where toggling one path breaks another silently.
- **Open items**: features described in this doc that aren't yet
  implemented (these are the "todo" list).
