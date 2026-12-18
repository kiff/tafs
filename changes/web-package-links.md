- **tafs on the web's package** follows links before it empties its output folder, so a link into the repository is refused like the repository itself. See [web.md](../docs/web.md).
A `..` in the output path is refused too, and the package empties and writes the one real path it checked.
