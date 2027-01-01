Sutra Clipper 1.2.0
===================

Install in Chrome 127 or later
------------------------------

1. Extract sutra-extension.zip into a permanent folder. Keep the folder in place.
2. Open chrome://extensions and enable Developer mode.
3. Select Load unpacked and choose the folder containing manifest.json.
4. Pin Sutra Clipper from Chrome's Extensions menu. Disable any older Sutra
   extension if it adds duplicate menu items.
5. In the same Chrome profile, sign in at https://sutra-three.vercel.app/login
   with Google or email. Reopen the popup on a web page.

Save a signal
-------------

* Use the optional cue to remember why a source matters. Reopen a saved
  item from the confirmation. Duplicate page notices allow a separate copy.
* Open the toolbar popup or press Alt+Shift+S (Control+Shift+S on Mac).
* Review the page, edit its title, choose a collection and enter optional
  comma-separated tags. Click Save page. Sutra generates the page preview.
* Highlight a passage and right-click "Clip selection to Sutra" to review
  the text in Note mode. You can remove the source link before saving.
* For an independent note, switch to Note and type your text.
* Right-click a link and choose "Save link to Sutra" to clip its destination.
* Ctrl+Enter or Command+Enter saves from the popup. Chrome may reserve some
  shortcuts. You can assign another at chrome://extensions/shortcuts.
* A check mark means saved. A plus means to open the popup to review a clip.
  An exclamation mark indicates an error. If a request times out, check the
  dashboard before retrying to avoid saving the same item twice.

Privacy and limits
------------------

Only sutra-three.vercel.app gets persistent host access. The extension uses
activeTab for the invoked tab, contextMenus for user-initiated clipping and
storage.session for temporary capture and save state. It has no persistent
all-sites content script. It uses the browser's Sutra session and does not
read passwords or copy cookies. Note drafts are optional. When enabled, a draft stays in session memory
for this tab. It is only restored for the same account and page within 30
minutes. Expired drafts are discarded on reopen. Close the tab or discard
to remove it. Nothing is submitted until you choose Save.
After pressing Save, the background worker submits your capture to Sutra.

Only save material you are comfortable sending to Sutra and its configured
AI services. Page mode sends a link for server-side retrieval. Pages behind
a login may be inaccessible. For those, clip a permitted excerpt as a note.
Review URLs for personal data before sharing them. Some auth parameters,
non-web URLs and browser-internal pages are excluded from page capture.
If sign-in is not recognized, open Sutra in the same Chrome profile, confirm
its dashboard loads, and check the extension's site access for Sutra.

This is an unpacked build for the production Sutra site. It contains plain
JavaScript, HTML, CSS and the project's own icons. No build step is required.
