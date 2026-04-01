# Paper to Chat 📄💬

ジャーナル論文のページでワンクリックするだけで，論文のタイトル・著者・DOI・日本語解説をTeamsやDiscordに投稿するChrome拡張です。

Gemini API（無料枠）を使って，アブストラクトから日本語の解説を自動生成します。

## 完成イメージ

論文ページで拡張アイコンをクリック → 論文情報を確認 → 「投稿する」で完了。

## セットアップ

### 1. Chromeにインストール

1. このリポジトリをクローンまたはZIPでダウンロード
2. `chrome://extensions/` を開く
3. 右上の「デベロッパー モード」をONにする
4. 「パッケージ化されていない拡張機能を読み込む」をクリック
5. ダウンロードしたフォルダを選択

### 2. Webhook URLを設定

#### Discord の場合

サーバー設定 → 連携サービス → ウェブフック → 新しいウェブフック → URLをコピー

#### Teams の場合（Power Automate経由）

Teamsの旧Incoming Webhook（コネクタ方式）は2025年末に廃止されました。
現在はPower Automateのワークフローを使います。

1. [Power Automate](https://make.powerautomate.com) にアクセス
2. 「作成」→「インスタント クラウド フロー」
3. トリガー：**Teams Webhook 要求を受信したとき**
   - 「フローをトリガーできるユーザー」を **「誰でも」** に設定
4. アクション：**チャットまたはチャネルでメッセージを投稿する**
   - 投稿先：チャネル
   - チーム・チャネル：投稿先を選択
   - メッセージ：`fx` タブで `triggerBody()?['message']` と入力
5. 保存後，トリガーを展開して表示される **HTTP POST URL** をコピー

### 3. Gemini APIキーの取得（無料・クレカ不要）

1. [Google AI Studio](https://aistudio.google.com/apikey) にアクセス
2. 「Create API Key」をクリック
3. 表示されたキーをコピー

無料枠で1日1,500リクエストまで使えます。

### 4. 拡張の設定

1. 拡張アイコンをクリック → ⚙ 設定
2. Webhook URLを貼り付け
3. 「Gemini APIで解説を自動生成」をONにする
4. Gemini APIキーを貼り付け → 保存

## 使い方

1. ジャーナルの論文ページを開く
2. 拡張アイコンをクリック
3. 論文情報が表示される
4. 「💬 投稿する」をクリック

## 対応サイト

`citation_*` メタタグ（Highwire Press標準）に対応しています：

- PubMed / PubMed Central
- ScienceDirect (Elsevier)
- Wiley Online Library
- SpringerLink / Nature
- Taylor & Francis Online
- SAGE Journals
- APA PsycNet
- Oxford Academic
- Cambridge University Press
- JSTAGE
- CiNii Research
- その他 `citation_title` メタタグを持つサイト全般

## ファイル構成

```
paper-to-chat/
├── manifest.json    # 拡張マニフェスト (Manifest V3)
├── content.js       # 論文メタデータ抽出（content script）
├── background.js    # Webhook投稿 & Gemini API呼び出し（service worker）
├── popup.html       # ポップアップUI
├── popup.js         # ポップアップのロジック
├── icons/
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

## クレジット

矢野雅貴さん（[@masayano_](https://x.com/masayano_)）の[ツイート](https://x.com/masayano_/status/2038646565301284898)にインスピレーションを受けて作成しました。

## ライセンス

MIT
