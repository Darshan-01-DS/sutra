# Sutra Clipper

The Sutra dashboard distributes [Sutra Clipper 1.2.0](../public/sutra-extension.zip). Its unpacked source is in [clipper](./clipper). Load that directory directly in Chrome 127 or later. See [installation and permissions](./clipper/README.txt).

The older Vite project and its dist directory are retained for reference. They do not build the current dashboard download.

## Releasing a change

1. Update the files in `clipper/` and bump the version in its manifest and README.
2. From the repository root, rebuild the ZIP with the manifest at its root. For example, run `python -c "import shutil; shutil.make_archive('public/sutra-extension', 'zip', 'sutra-extension/clipper')"` with a clean source folder.
3. Update the version and download query string in `src/components/ui/ExtensionModal.tsx`. Commit the source and archive together.
4. After deployment, sign in to the dashboard and verify the downloaded archive against the committed ZIP. Existing unpacked installations require a manual update.
