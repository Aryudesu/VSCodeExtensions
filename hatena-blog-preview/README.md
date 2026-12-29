# Hatena Blog Preview

**はてな記法で書いた記事を、VS Codeで編集しながらプレビュー。**

Hatena Blog Preview は、はてなブログの下書きや過去の記事をローカルで管理するための Visual Studio Code 拡張機能です。見出しや目次、引用、表、LaTeX 数式などをリアルタイムに描画し、ソースコードと完成イメージを並べて確認できます。

数学・科学・技術記事はもちろん、日々のブログ執筆や記事の整理にも活用できます。

> An unofficial local preview extension for Hatena markup in Visual Studio Code, featuring KaTeX math rendering, live preview, synchronized scrolling, and article search. The current interface is in Japanese.

## 主な機能

- **リアルタイムプレビュー** — 記事を編集すると、保存前の内容も隣のプレビューへ反映。
- **LaTeX 数式表示** — はてな記法の `[tex:...]` を KaTeX で描画。行内数式、分数、積分、行列、複数行の数式に対応。
- **スクロール同期** — ソースとプレビューを双方向で連動。数式や空行による高さの違いも考慮します。
- **記事一覧・全文検索** — ローカルフォルダーの記事を年別に整理し、タイトルや本文から検索。
- **数式の構文チェック** — KaTeX が解釈できない数式や、はてなブログで HTML と誤認される可能性のある数式内の半角 `<` を警告し、該当するソース行へ移動。半角 `<` の代わりに `\lt`（例：`[tex:a\lt b]`）を推奨します。
- **表示のカスタマイズ** — ライト／ダーク／自動テーマ、表示記事の固定、同期の ON/OFF。
- **ローカルで動作** — はてなアカウント、API キー、外部 CDN は不要。記事本文は外部へ送信しません。

## 使ってみる

1. VS Code 1.85 以上で、記事を保存したフォルダーを開きます。
2. `.txt`、`.hatena`、`.hatenablog` などの記事ファイルを開きます。
3. エディター右上のプレビューアイコン、またはコマンドパレットの **Hatena Blog: プレビューを横に表示** を選びます。
4. ソースを編集し、隣に表示されたプレビューを確認できます。

例えば次のような記事をテキストファイルに保存し、プレビューしてみてください。

```text
* 数式を書いてみる

[:contents]

** 三平方の定理
直角三角形の辺について、次の等式が成り立ちます。

[tex:a^2+b^2=c^2]

** オイラーの公式
[tex:e^{i\theta}=\cos\theta+i\sin\theta]
```

### 便利な操作

| 操作 | 機能 |
|---|---|
| 左側の Hatena Blog（Σ）アイコン | 記事一覧 |
| 記事一覧の検索アイコン | タイトル・本文の全文検索 |
| Ctrl+K → V（macOS: Cmd+K → V） | プレビューを横に表示（.txt またははてな記法モード） |
| プレビューの Alt+クリック | 対応するソース行に移動 |
| 数式の構文警告をクリック | エラーの位置を確認 |
| はてな記法モードに切り替え | ソースの基本的な構文色分け |

## インストール

現在は VSIX からの手動インストールに対応しています。配布済みの VSIX を入手するか、下記の「開発と再パッケージ」の手順で生成してください。

1. VS Code の拡張機能ビュー（Ctrl+Shift+X／macOS: Cmd+Shift+X）を開きます。
2. 右上の「…」から「VSIX からのインストール…」を選びます。
3. 入手した VSIX ファイルを選択します。

`code` コマンドが利用できる場合は、ターミナルからもインストールできます。

```sh
code --install-extension hatena-blog-preview-0.1.2.vsix
```

> 初期の試用版（拡張機能ID `math-blog-tools.hatena-blog-preview`）をインストール済みの場合は、競合を避けるため旧版をアンインストールしてから公開版（`Aryu.hatena-blog-preview`）をインストールしてください。

## 対応記法

| はてな記法 | 表示 |
|---|---|
| `[tex: ... ]` | KaTeX による数式表示。単独行はディスプレイ数式（中央寄せ） |
| `[tex:\begin{align*} ... \end{align*}]` | 複数行の数式 |
| `[:contents]` | 記事内リンク付きの目次 |
| `* 見出し` / `** 小見出し` | 段階付きの見出し |
| `====` | 区切り線 |
| `- 項目` / `-- 項目` / `+ 項目` | リスト |
| `>>` / `<<` | 引用 |
| `>\|\|` / `\|\|<` | コードブロック |
| `\|*項目\|*値\|` | 表 |
| `[https://...:embed:cite]` | 外部リンク |
| `[f:id:...]` | はてなフォトライフへの画像参照リンク |
| `<details>` と `<summary>` | 折りたたみ（行ごとの記法） |
| `<b>`、`<i>` 等 | 一部の安全なインライン装飾 |

## 設定

設定画面で Hatena Blog Preview を検索してください。

| 設定 | 初期値 |
|---|---|
| `hatenaPreview.filePattern` | `**/*.{txt,hatena,hatenablog,md}` |
| `hatenaPreview.excludePattern` | Git・依存ライブラリ・ビルドディレクトリを除外 |
| `hatenaPreview.syncScroll` | true |
| `hatenaPreview.mathDiagnostics` | true |
| `hatenaPreview.theme` | light |
| `hatenaPreview.followActiveEditor` | true |

年・日付フォルダー（`2026/20261227/1_記事名.txt`）の場合、記事名の先頭番号を取り除き、年で分類します。

## 制限事項・プライバシー

- **はてなブログ非公式の独立した拡張機能です。** はてな株式会社との提携・承認を示すものではありません。はてなブログの公式レンダラーや CSS、全記法との完全互換ではありません。
- 数式は同梱の KaTeX でローカル描画します。インターネット接続、API キー、外部 CDN は不要です。
- 外部画像や埋め込みカードは自動取得せず、参照リンクで表示します。ブログへの投稿・同期やアカウント連携は行いません。リンクのクリック時に既定のブラウザーで開きます。
- 任意の HTML、JavaScript、iframe 等は実行せず、対応外の HTML タグは原文として表示します。
- 数式警告は括弧や KaTeX の構文・対応コマンドの問題、およびはてなブログとの互換性に関する警告です。数学的な誤りの検証や証明の査読を行う機能ではありません。
- 拡張機能は記事ファイル自体を改変せず、記事本文を外部サーバーへ送信しません。設定は VS Code の設定に保存します。
- VS Code 1.85 以上を対象にしています。Windows での利用報告があります。すべての OS や VS Code のバージョンでの動作を保証するものではありません。

## 開発と再パッケージ

Node.js 22.12 以上（開発・パッケージ化用）が必要です。VSIX の利用に Node.js の個別インストールは不要です。

```sh
npm ci
npm test
npm run package
```

このコマンドで VSIX を生成します。Extension Development Host を利用する場合は VS Code でこのソースフォルダーを開き、F5 から拡張機能開発ホストを起動してください。

数式表示には [KaTeX](https://katex.org/) を利用しています。KaTeX は MIT ライセンスのオープンソースソフトウェアです。

## 不具合報告・機能の提案

改善の提案や問題の報告は [GitHub Issues](https://github.com/Aryudesu/VSCodeExtensions/issues) へお寄せください。ソースコードは [GitHub](https://github.com/Aryudesu/VSCodeExtensions) で公開しています。

MIT ライセンスで配布しています。
