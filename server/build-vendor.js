const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'public', 'vendor');
fs.mkdirSync(OUT, { recursive: true });

async function main() {
  await esbuild.build({
    entryPoints: [require.resolve('highlight.js/lib/common')],
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'hljs',
    outfile: path.join(OUT, 'hljs.min.js')
  });

  const markedRoot = path.dirname(require.resolve('marked/package.json'));

  await esbuild.build({
    entryPoints: [path.join(markedRoot, 'lib', 'marked.umd.js')],
    minify: true,
    format: 'iife',
    outfile: path.join(OUT, 'marked.min.js')
  });

  fs.copyFileSync(
    require.resolve('dompurify/dist/purify.min.js'),
    path.join(OUT, 'dompurify.min.js')
  );
  fs.copyFileSync(
    require.resolve('highlight.js/styles/atom-one-dark.min.css'),
    path.join(OUT, 'hljs-theme.css')
  );

  const katexRoot = path.dirname(require.resolve('katex/package.json'));
  fs.copyFileSync(path.join(katexRoot, 'dist', 'katex.min.js'), path.join(OUT, 'katex.min.js'));
  fs.copyFileSync(path.join(katexRoot, 'dist', 'katex.min.css'), path.join(OUT, 'katex.min.css'));
  fs.cpSync(path.join(katexRoot, 'dist', 'fonts'), path.join(OUT, 'fonts'), { recursive: true });

  const markedKatexRoot = path.dirname(require.resolve('marked-katex-extension/package.json'));
  fs.copyFileSync(
    path.join(markedKatexRoot, 'lib', 'index.umd.js'),
    path.join(OUT, 'marked-katex.min.js')
  );

  console.log('Built bundles in public/vendor/');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
