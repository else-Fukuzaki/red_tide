#!/usr/bin/env bash
# 赤潮データの毎日の更新（cron から毎日 19:00 JST に実行。手動でも実行できる）。
# 1. ブログの記事を取り込む  2. 観測日の環境データを取る  3. 全観測日のデータで画面を作り直す
# 4. 公開サイト（nginx の公開フォルダ）へ画面をコピーする
# 途中が失敗しても、取れた分で 4 まで進める。どれかが失敗したら終了コード 1。画面の作成に失敗したら前の画面が残る。
# ログ: logs/daily-update.log
set -uo pipefail

export PATH="/usr/local/bin:/usr/bin:/bin"
cd "$(dirname "$0")/.." || exit 1

PUBLIC_DIR=/var/www/akashio

mkdir -p logs
exec >> logs/daily-update.log 2>&1

# 前の実行が残っていたら重ねて動かさない
exec 9> logs/daily-update.lock
if ! flock -n 9; then
  echo "=== $(date '+%F %T') 前の更新が実行中のため中止 ==="
  exit 1
fi

echo "=== $(date '+%F %T') 更新開始 ==="
status=0
npm run --silent ingest || { echo "ブログ取り込みで失敗あり"; status=1; }
npm run --silent env || { echo "環境データ取得で失敗あり"; status=1; }
# 画面を作れたときだけ公開する。途中の画面を見せないよう、別名でコピーしてから入れ替える
if node_modules/.bin/tsx prototype/build-ui.ts; then
  if cp prototype/dist/standalone/index.html "$PUBLIC_DIR/.index.html.tmp" \
    && chmod 644 "$PUBLIC_DIR/.index.html.tmp" \
    && mv -f "$PUBLIC_DIR/.index.html.tmp" "$PUBLIC_DIR/index.html"; then
    echo "公開サイトへコピー済み"
  else
    echo "公開サイトへのコピーで失敗あり"; status=1
  fi
else
  echo "画面の作成で失敗あり"; status=1
fi
echo "=== $(date '+%F %T') 更新終了（終了コード $status） ==="
exit "$status"
