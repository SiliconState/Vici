# The source of Vicus

What Vicus is and how to use it: [the front page](../README.md) and [the documentation](../docs/README.md).

```sh
npm install
node build.mjs                 # everything into dist/, in about a second
node dist/home.mjs --window    # the desktop program, from source
node test/all.mjs              # every check, about three minutes; needs Chrome
```

[Developing Vicus](../docs/develop.md) says what the other options make, where everything is, and how a new version is published. [Writing tools](../docs/tools.md) is about the tools on the canvas, which need none of this.
