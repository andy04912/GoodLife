#!/usr/bin/env bash
# 在正式主機上放綠界的密鑰，並讓遊戲讀到。一次問一個值，密鑰輸入時畫面不會顯示，也不會寫進檔案或指令紀錄。
#   開始收款：bash ecpay-setup.sh
#   停止收款：bash ecpay-setup.sh off
set -euo pipefail
NS=goodlife SECRET=goodlife-ecpay
if command -v kubectl >/dev/null && kubectl -n "$NS" get deploy game >/dev/null 2>&1; then K=(kubectl)
elif command -v k3s >/dev/null && sudo k3s kubectl -n "$NS" get deploy game >/dev/null; then K=(sudo k3s kubectl)
else echo '找不到遊戲。請確認這台是正式主機，而且你的帳號可以管理它。'; exit 1; fi
k() { "${K[@]}" -n "$NS" "$@"; }

restart() {
  echo '遊戲重新啟動中，約一分鐘，玩家會短暫斷線……'
  # 環境變數和重新啟動放在同一次更新，只會斷線一次；optional：沒有 Secret 時照樣能啟動，只是不賣鑽石
  local env='' key
  for key in ECPAY_MERCHANT_ID ECPAY_HASH_KEY ECPAY_HASH_IV ECPAY_CONTACT; do env+="${env:+,}{\"name\":\"$key\",\"valueFrom\":{\"secretKeyRef\":{\"name\":\"$SECRET\",\"key\":\"$key\",\"optional\":true}}}"; done
  k patch deploy game --type strategic -p "{\"spec\":{\"template\":{\"metadata\":{\"annotations\":{\"goodlife/ecpay\":\"$(date +%s)\"}},\"spec\":{\"containers\":[{\"name\":\"game\",\"env\":[$env]}]}}}}" >/dev/null
  k rollout status deploy/game --timeout=300s >/dev/null || { echo '遊戲沒有順利啟動，請把這行訊息告訴 Claude。'; exit 1; }
  local line; line=$(k logs deploy/game -c game --tail=200 | grep '綠界付款：' | tail -1 || true)
  echo "${line:-遊戲還不是有綠界付款的版本，等更新上線後就會生效。}"
}

if [ "${1:-}" = off ]; then
  k delete secret "$SECRET" --ignore-not-found >/dev/null
  restart; exit 0
fi

# 問一個值：$1 變數名稱、$2 說明、$3 格式、$4 格式不對時的提醒、$5 是否隱藏
ask() {
  local v
  while true; do
    if [ "$5" = hide ]; then read -rsp "$2（貼上後按 Enter，畫面不會顯示）：" v </dev/tty; echo; else read -rp "$2：" v </dev/tty; fi
    v=$(printf %s "$v" | tr -d '[:space:]')
    if [[ $v =~ $3 ]]; then printf -v "$1" %s "$v"; [ "$5" = hide ] && echo "　收到，共 ${#v} 個字。"; return 0; fi
    echo "　$4"
  done
}
echo '在綠界後台的「介接資訊」頁，用「金流、MPOS」那一組。'
ask ID '1/4 商店代號' '^[0-9]{5,10}$' '商店代號只有數字，請再貼一次。' show
ask KEY '2/4 HashKey' '^[A-Za-z0-9]{8,64}$' '格式不對。如果中間有很多點，那是遮住的版本，請先按顯示或複製完整的。' hide
ask IV '3/4 HashIV' '^[A-Za-z0-9]{8,64}$' '格式不對。如果中間有很多點，那是遮住的版本，請先按顯示或複製完整的。' hide
ask CONTACT '4/4 客服信箱（玩家看得到）' '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$' '請輸入一個信箱。' show

# 從標準輸入送出，密鑰不會出現在主機的程序列表；server-side 不會在 Secret 裡多留一份明文
k apply --server-side --force-conflicts -f - >/dev/null <<EOF
{"apiVersion":"v1","kind":"Secret","metadata":{"name":"$SECRET","namespace":"$NS"},"stringData":{"ECPAY_MERCHANT_ID":"$ID","ECPAY_HASH_KEY":"$KEY","ECPAY_HASH_IV":"$IV","ECPAY_CONTACT":"$CONTACT"}}
EOF
unset KEY IV
echo '密鑰放好了。'
restart
