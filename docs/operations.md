# 運用メモ

本番の Cloudflare Worker `prince-tube`（[https://prince-tube.tokyo-air.workers.dev/](https://prince-tube.tokyo-air.workers.dev/)）を運用するときの注意と手順です。仕組みの説明は README の「準備」「同期と保存」「Cloudflare」にあり、ここでは繰り返しません。

書いてあるのは次の 3 つです。

- YouTube API キーの扱い。2026 年 8 月に本番で実際に起きた失敗（デプロイのエラー 10215、`if:` に secrets を書いた workflow、Referer による拒否）を含みます。
- ライブラリ（KV）が壊れたときに残る写しと、その戻し方。
- デプロイ後の確認。

## YouTube API キー

本番のキーは Worker の秘密変数 `YOUTUBE_API_KEY` にだけ置きます。GitHub Actions のステップ「Put YouTube API key」が、デプロイの成功後に、GitHub Secrets の `YOUTUBE_API_KEY`（空なら `VITE_YOUTUBE_API_KEY`）を `npx wrangler secret bulk` で Worker に載せます（[`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)）。このステップは `main` への push と手動実行（`workflow_dispatch`）で走り、PR のプレビューでは走りません。

GitHub Secrets のキーが空のときは、このステップは何もせずに成功扱いで終わります。Actions が緑でも、キーが載っているとは限りません。下の「デプロイ後の確認」で確かめます。

### 本番ビルドに `VITE_` でキーを渡さない

`VITE_` で始まる環境変数は、ビルド時にクライアントの JS に埋め込まれます。Vite の文書は「`VITE_*` variables should _not_ contain sensitive information such as API keys.」と書いています（[Env Variables and Modes](https://vite.dev/guide/env-and-mode)）。

このリポジトリでは、`VITE_YOUTUBE_API_KEY` を読むのは `npm run dev` のときだけです（[`src/youtube/dataApi.ts`](../src/youtube/dataApi.ts) の `import.meta.env.DEV`）。2026-12-20 に、偽のキーを `VITE_YOUTUBE_API_KEY` に入れて `vite build` し、`dist/` にキーが入らないことを確かめました。GitHub Actions のビルドのステップにも、このキーを渡さないでください。

### `wrangler-action` の `secrets:` は使わない

2026 年 8 月、`cloudflare/wrangler-action` の `secrets:` 入力でキーを載せるようにしたところ、`main` の本番デプロイが Cloudflare のエラー 10215 で失敗しました。PR #8 の記録では、原因は次のとおりです。`secrets:` はデプロイより前にキーを載せる。PR のプレビュー（`versions upload`）で上げた、まだデプロイしていない版が残っていると、そこで失敗する。そのため、デプロイが成功したあとで、別のステップから `wrangler secret bulk` を実行する形に変えました（PR #8 でマージ）。

### `if:` に `secrets.*` を書かない

同じ時期に、`if:` に `secrets.*` を書いた workflow が GitHub に受け付けられませんでした。GitHub の文書も「Secrets cannot be directly referenced in `if:` conditionals.」と書いています（[Using secrets in GitHub Actions](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)）。キーが空かどうかは、今の workflow と同じく、`env:` で渡してステップの中の `if [ -z "$YOUTUBE_API_KEY" ]` で判定します。

### Google が `Requests from referer … are blocked` を返したら

Google Cloud Console でキーに付けたウェブサイトの制限が、Worker の送る Referer を許可していないということです。Worker は Google へ `Referer: https://prince-tube.tokyo-air.workers.dev/` を付けて呼びます（[`worker/youtube.ts`](../worker/youtube.ts) の `SITE_REFERER`）。

- 2026 年 8 月にこのエラーが出ました。そのとき Referer を `…/index.html` に変える PR #9 が出ましたが、マージされていません。今のコードは上の `/` のままです。
- 2026-12-20 の時点では、今のキーの設定で、Worker 経由の動画情報の取得（`/api/youtube/videos`）は通っています。検索（`/api/youtube/search`）は割り当てを多く使うので、この確認では試していません。
- README の「準備」は、ウェブサイトの制限に `https://prince-tube.tokyo-air.workers.dev/*` を入れる手順です。この形の制限に、末尾が `/` だけの Referer が一致するかは、このリポジトリでは確かめていません。

また弾かれたら、Console でキーの制限を確かめます。本番のキーはブラウザに出ないので、ウェブサイトの制限を外し、API の制限（YouTube Data API v3 のみ）だけにしても、キーは公開されません。制限が無ければ、Referer で拒否されることはありません。

## ライブラリ（KV）

- 正本は KV のキー `library` にある 1 つだけです。Worker は、届いた保存の内容がサーバーと違うときだけ書き込み、そのとき直前の版を `library:prev` に移します（[`worker/index.ts`](../worker/index.ts)）。それより古い版はありません。
- ライブラリのデータは git に入っていません。リポジトリにあるのは初期の 5 本の動画（[`src/storage/seed.ts`](../src/storage/seed.ts)）だけです。ブラウザの localStorage にも、ライブラリは保存されていません。そのため、KV の `library` が壊れたとき、手元に残る写しは `library:prev` だけです。
- 画面は、視聴回数や選択中の動画が変わっただけでも保存します。そのため、壊れたあとにどこかのタブで再生や編集を続けると、`library:prev` はすぐ壊れた版で上書きされます。
- `npm run dev` で手元から開いても、本番のライブラリを読み書きします（README の「起動」）。手元で試すときも、本番の `library:prev` が動きます。
- 縮める保存や、初期の状態へ戻す保存を Worker が拒否する決まりは、README の「同期と保存」の「Worker の守り」にあります。`?force=1` を付けた PUT は、そのうち「動画が半分未満に減る保存の拒否」だけをすり抜けます（初期の動画だけへ戻す保存は、付けても 409 のまま）。手で `/api/library` へ PUT するときは付けないでください。
- KV の名前空間の ID は [`wrangler.jsonc`](../wrangler.jsonc) に書かれていません（バインディング名 `LIBRARY` だけ）。名前空間そのものを消したり作り直したりすると、ライブラリは戻せません。

### 壊れたことに気づいたら：`library:prev` から戻す

以下の wrangler のコマンドは、`--help` でオプションがあることだけを確かめました（`package-lock.json` の wrangler 4.125.0 と、4.176.0 の両方）。本番に対してはまだ実行していません。Cloudflare にログインした手元で実行します。

1. **ライブラリを開いているタブを、すべての端末で閉じます。** 開いたままだと、再生や編集の保存で `library:prev` が上書きされます。また、戻したあとでも、開いたままのタブは手元の版を持ち続け、次の保存で戻した版を上書きします（手元の編集回数 `dataRev` のほうが大きいため。README の「合わせ方」）。

2. 名前空間の ID を調べます。名前空間が複数あって見分けがつかないときは、次の手順で `library` を取り出してみて、`videos` を含む JSON が返るものを使います。

    ```
    npx wrangler kv namespace list
    ```

3. 今の版と直前の版を、ファイルに取り出します。`--remote` を付けないと、手元の開発用ストレージを読みます。取り出した `library-prev.json` を開いて、壊れる前の版であることを確かめます。

    ```
    npx wrangler kv key get library --namespace-id <ID> --remote --text > library.json
    npx wrangler kv key get library:prev --namespace-id <ID> --remote --text > library-prev.json
    ```

4. 直前の版を正本へ書き込みます。`wrangler kv key put` は Worker を通らないので、`library:prev` は動かず、Worker の守りも働きません。

    ```
    npx wrangler kv key put library --path library-prev.json --namespace-id <ID> --remote
    ```

5. ページを開き直し、ライブラリが戻ったことを確かめます。下の「デプロイ後の確認」の 3 つ目で、動画の数も確かめられます。

## デプロイ後の確認

デプロイのあと、次の 3 つを確かめます。どれも 2026-12-20 に本番で実行し、ここに書いた結果になりました。

YouTube のキーが Worker に載っているか。`{"configured":true}` と `HTTP 200` が出れば載っています。

```
curl -s -w '\nHTTP %{http_code}\n' https://prince-tube.tokyo-air.workers.dev/api/youtube/status
```

Google への代理が通るか。`HTTP 200` が出て、`items` に動画が 1 件入れば通っています。キーの制限で弾かれると、Google のエラーとそのステータスがそのまま返ります。この確認は YouTube Data API の割り当てを少し使います。

```
curl -s -w '\nHTTP %{http_code}\n' "https://prince-tube.tokyo-air.workers.dev/api/youtube/videos?part=id&id=Zi9nlmMA12Y"
```

ライブラリが残っているか。動画の数が出ます（2026-12-20 の時点で 1873 本）。KV が空なら、数の代わりに `{"error": "empty"}` が出ます。数が 5 本以下なら、初期の状態に戻っていないか疑ってください。

```
curl -s https://prince-tube.tokyo-air.workers.dev/api/library | jq 'if .videos then (.videos | length) else . end'
```
