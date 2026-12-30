import path from 'node:path';
import { defineConfig } from '@rspack/cli';
import { CopyRspackPlugin } from '@rspack/core';
import { main as syncDev } from './scripts/sync-dev.mjs';

const root = import.meta.dirname;
const partial = path.join(root, 'partials/workbench.html');
const seed = 'content/ekf-content.js';

export default defineConfig({
  context: root,
  entry: {
    app: ['./styles.css', './app.js'],
    tree: ['./tree.css', './tree.js'],
  },
  output: {
    path: path.join(root, 'dist'),
    clean: true,
    publicPath: './',
    filename: '[name].js',
    cssFilename: ({ chunk }) => chunk?.name === 'app' ? 'styles.css' : '[name].css',
  },
  devtool: process.env.NODE_ENV === 'development' ? 'eval-cheap-module-source-map' : false,
  module: { rules: [{ test: /\.css$/i, type: 'css' }] },
  plugins: [
    {
      apply(compiler) {
        compiler.hooks.beforeCompile.tap('Workbench', () => syncDev([]));
        compiler.hooks.thisCompilation.tap('Workbench', compilation => {
          compilation.fileDependencies.add(partial);
        });
      },
    },
    new CopyRspackPlugin({
      patterns: [
        'index.html', 'dev.html', 'tree.html',
        { from: 'assets/map*.jpg', to: '[path][name][ext]' },
        { from: seed, to: seed, info: { minimized: true } },
      ],
    }),
  ],
  devServer: {
    host: '127.0.0.1',
    port: 4173,
    static: false,
    hot: true,
    liveReload: true,
    watchFiles: ['index.html', 'dev.html', 'tree.html', seed, 'assets/map*.jpg'],
    devMiddleware: { publicPath: '/' },
  },
});
