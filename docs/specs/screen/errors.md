---
sources:
  - web/src/app/(protected)/errors/page.tsx
  - web/src/components/errors/PeriodFilterSelect.tsx
  - web/src/app/error.tsx
  - core/src/errors/reader.ts
  - core/src/errors/dynamodb-reader.ts
  - web/src/lib/errors/unreadable.ts
  - web/src/lib/errors/back-href.ts
  - web/src/lib/errors/list-with-cursor-fallback.ts
  - web/src/components/errors/SeverityChip.tsx
sources_hash: bc8545db98e97751ecd8c836173117bb4b411e23ce7dff6d7a894e93e7556cc6
---

# エラー履歴一覧画面

プラットフォーム上で起きた[エラーイベント](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/specs/term/error-event.md)を、新しい順に一覧する。サービスと期間で絞り込み、行から詳細へ進む。

## 入口

- パスは `/errors`
- ダッシュボードの「エラー履歴を表示」と、詳細画面の「← エラー履歴に戻る」から来る
- 問い合わせの `serviceId`、`period`、`cursor` で、絞り込みとページを決められる
- 未ログインのとき (セッションが取れないとき) は、画面自身が Auth サービスのサインイン画面 (`/signin`) へリダイレクトする。戻り先は付かない。サインイン画面の場所は環境変数 `NEXT_PUBLIC_AUTH_URL`、なければ `NEXTAUTH_URL` で、どちらもなければ相対の `/signin` へ移る

## 表示の条件

- `errors:read` を持つ利用者だけ。権限がなければ、一覧を読まずに「アクセス権限がありません」を出す ([権限とロール](../term/permission.md))。画面には「アクセスを更新」と「再ログイン」のボタンが付き、Auth サービスへ遷移する (nagiyu/nagiyu-ui の `docs/feedback-views.md`)。その下に「← ダッシュボードへ戻る」のボタンが付く

## 表示するもの

| 部分 | 内容 |
|---|---|
| 絞り込み | サービス ID (文字列。前後の空白を除いて完全一致。空白だけなら絞らない)、期間 (直近 24 時間・直近 7 日・直近 30 日・指定なし)、「絞り込み」ボタン |
| 位置が読めない警告 | `cursor` が読めなかったときだけ、絞り込みの下に出す |
| 読めない記録の警告 | そのページに読めない記録があるときだけ、絞り込みの下に出す |
| 一覧 | 広い画面 (`sm` 以上) は表で、列は発生時刻 (JST。秒まで)、サービス、重大度、タイトルと概要、「詳細」のリンク。狭い画面は 1 件ずつの縦積みで、重大度・サービス・発生時刻の下にタイトルと概要を並べ、1 件の全体が詳細へのリンクになる |
| 次のページ | 続きがあるときに、一覧の下に出すボタン |

- 期間の初期値は直近 24 時間。`period` が 4 つの値 (`24h`、`7d`、`30d`、`all`) のどれでもなければ、直近 24 時間として扱う。期間は、画面を開いた (サーバーが描画した) 時刻から数える。「指定なし」は期間で絞らない
- 一覧は発生時刻の新しい順で、1 ページ 50 件。総件数は出さない
- 重大度は見た目を変える (`info` は青の塗り、`warning` は橙の塗り、`error` は赤の枠線、`critical` は赤の塗り)。`error` と `critical` を見分けられるようにするため
- タイトルは太字で、80 文字までで切り、超えると `…` を付ける。概要は、本文を同じく 80 文字までで切る。長いタイトルで 1 行が高くなり、ほかの行が画面から押し出されないためで、全文は詳細画面で読める
- 狭い画面で表をやめるのは、表の列が収まらず、重大度やタイトルが表の横スクロールの先に隠れるためである。縦積みでは、空白の無い長いタイトルや概要も、画面の幅で折り返す
- 表の行は押せないので、行に hover の色を付けない
- 「次のページ」は、`serviceId` (前後の空白を除いた値)、`period`、続きの位置 (`cursor`) を引き継ぐ。絞り込みの入力欄にも、前後の空白を除いた値を出す。ちょうど 50 件で終わるときも出ることがあり、その次のページは空になる
- 「絞り込み」は、フォームの内容で `/errors` を開き直す。`cursor` は引き継がず、1 ページ目に戻る
- 画面の下に「← ダッシュボードへ戻る」がある
- 読めない記録は、保存された項目が欠けている、型が違う、`source` や `severity` が許可外の記録 ([エラーイベントのテーブル](https://github.com/nagiyu/nagiyu-platform/blob/develop/docs/platform/specs/data/error-events.md))。一覧の行には出さず、警告にまとめる
    - 警告の文は「読めない記録が N 件あります。一覧には出していません。」で、記録ごとに「サービス: … / 発生時刻: … / ID: … / 理由: …」を 1 行ずつ並べる。発生時刻は JST の秒まで
    - サービス・発生時刻・ID は保存のキーから取る。キーから取れないものは「不明」にする。理由は読めなかった原因の文 (例: `エンティティデータが無効です: フィールド "Severity" が不正です。許可される値: info, warning, error, critical`)
    - 詳細へのリンクは付けない
    - 読めない記録も 1 ページ 50 件のうちに数える。ページの全部が読めない記録なら、警告と「エラー履歴がありません」の両方が出る
    - 読めない記録があったことは、件数と先頭 10 件の内訳をサーバーのログにも出す

## 状態

- 0 件のときは「エラー履歴がありません」。期間や `serviceId` の絞り込みで 0 件のときも同じ
- `cursor` が読めない (デコードできない、または今の `serviceId` と `period` の問い合わせと合わない) ときは、共通のエラー画面にせず、`cursor` を外して 1 ページ目を読み直す。一覧の上に警告「ページの位置が読めないため、最初のページを表示しています」を出す。`cursor` を付けていない問い合わせの失敗は、この扱いにしない
- 読み込みはサーバーで済ませてから描画するので、読み込み中の表示はない
- 履歴の読み込みが失敗したとき (テーブル名の環境変数がないなど) は、共通のエラー画面「エラーが発生しました」を出す。「もう一度試す」と「トップページへ戻る」のボタンが付く (nagiyu/nagiyu-ui の `docs/feedback-views.md`)。例外の内容は画面に出さない。クライアントが受け取った例外をブラウザのコンソールに出すが、本番ではサーバー側の例外の中身はクライアントに伏せられ、`digest` だけが届く。詳しい内容は、サーバーのログで見る

## 操作

| 操作 | 結果 |
|---|---|
| 絞り込み | サービス ID と期間を問い合わせに付けて、`/errors` を開き直す |
| 詳細 (狭い画面では 1 件の全体) | [エラー詳細画面](./error-detail.md)を開く。リンクは `eventId`、発生時刻、`serviceId` を持つ ([エラー詳細のキー](../term/error-event-key.md))。加えて `back` に、今の一覧の URL (`/errors?serviceId=…&period=…&cursor=…`) を持つ。`serviceId` は指定したときだけ、`period` は解決後の値、`cursor` は実際に使えたときだけ付く。詳細から戻ったときに、絞り込みと位置を引き継ぐため |
| 次のページ | 続きの位置を付けて `/errors` を開く。前のページに戻るボタンはない |
| ダッシュボードへ戻る | [ダッシュボード画面](./dashboard.md)を開く |

- 画面は [エラー履歴 API](../api/errors.md) を呼ばず、API と同じ読み取りの部品をサーバーで直接使う

## 画面の見た目

### 既定の期間 (直近 24 時間) に履歴がないとき

「エラー履歴がありません」を出す。絞り込みで 0 件のときも同じ文言になる。

| スマホ | PC |
|---|---|
| ![エラー履歴一覧画面 既定の期間 (直近 24 時間) に履歴がないとき (スマホ)](../../images/screen/errors-empty-mobile.png) | ![エラー履歴一覧画面 既定の期間 (直近 24 時間) に履歴がないとき (PC)](../../images/screen/errors-empty-desktop.png) |

### 通常表示

期間を「指定なし」にした例。重大度、発生元のサービス、題名と概要が並ぶ。

| スマホ | PC |
|---|---|
| ![エラー履歴一覧画面 通常表示 (スマホ)](../../images/screen/errors-default-mobile.png) | ![エラー履歴一覧画面 通常表示 (PC)](../../images/screen/errors-default-desktop.png) |

### サービス ID で絞り込んだとき

`livetalk-batch` だけを出す。

| スマホ | PC |
|---|---|
| ![エラー履歴一覧画面 サービス ID で絞り込んだとき (スマホ)](../../images/screen/errors-filtered-mobile.png) | ![エラー履歴一覧画面 サービス ID で絞り込んだとき (PC)](../../images/screen/errors-filtered-desktop.png) |

### 履歴が 1 ページに収まらないとき

50 件を超える履歴の末尾。一覧の下に「次のページ」を出す。

| スマホ | PC |
|---|---|
| ![エラー履歴一覧画面 履歴が 1 ページに収まらないとき (スマホ)](../../images/screen/errors-next-page-mobile.png) | ![エラー履歴一覧画面 履歴が 1 ページに収まらないとき (PC)](../../images/screen/errors-next-page-desktop.png) |

### 権限がないとき (`user-manager`)

「アクセス権限がありません」を出し、一覧は読まない。

| スマホ | PC |
|---|---|
| ![エラー履歴一覧画面 権限がないとき (`user-manager`) (スマホ)](../../images/screen/errors-access-denied-mobile.png) | ![エラー履歴一覧画面 権限がないとき (`user-manager`) (PC)](../../images/screen/errors-access-denied-desktop.png) |

### 読めない記録があるとき

`severity` が許可外 (`fatal`) の記録が 1 件混じった例。読めた記録は一覧に出し、読めない記録は警告にまとめる。

| スマホ | PC |
|---|---|
| ![エラー履歴一覧画面 読めない記録があるとき (スマホ)](../../images/screen/errors-unreadable-mobile.png) | ![エラー履歴一覧画面 読めない記録があるとき (PC)](../../images/screen/errors-unreadable-desktop.png) |

## つながり

```mermaid
flowchart TD
    D[ダッシュボード画面] --> S[エラー履歴一覧画面]
    S -->|詳細| S2[エラー詳細画面]
    S -->|同じ読み取りの部品| T[(error-events テーブル)]
    A[エラー履歴 API] --> T
    S -->|戻る| D
```
