#!/bin/zsh
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CUSTOM_HOME="$HOME/.t3-custom"
OWNER_FILE="$CUSTOM_HOME/userdata/dev-runner-owner.txt"
VP_ENV="$HOME/.config/vite-plus/env"
VP_BIN="$HOME/.local/share/vite-plus/bin/vp"

# Orijinal T3 Code'dan miras kalabilecek tüm ortam değişkenlerini temizle
for var in ${(k)parameters[(I)T3CODE_*]}; do
  unset "$var"
done
unset ELECTRON_RUN_AS_NODE 2>/dev/null || true

pause_and_exit() {
  local code="${1:-1}"
  echo ""
  echo "Pencereyi kapatmak için Enter'a bas..."
  read -r _
  exit "$code"
}

echo "=========================================="
echo "  T3 Code Custom (İzole Masaüstü Başlatıcı)"
echo "=========================================="
echo "Klasör    : $SCRIPT_DIR"
echo "Veri yolu : $CUSTOM_HOME"
echo ""

# Zaten çalışıyor mu kontrol et (dev-runner-owner.txt üzerinden)
if [ -f "$OWNER_FILE" ]; then
  OWNER_PID="$(sed -n 's/^pid \([0-9][0-9]*\).*/\1/p' "$OWNER_FILE" | head -1)"
  if [[ -n "$OWNER_PID" ]] && kill -0 "$OWNER_PID" 2>/dev/null; then
    echo "BILGI: T3 Code Custom zaten çalışıyor (PID: $OWNER_PID)."
    echo "Açık olan masaüstü pencerene geçebilir veya yeniden başlatmak için"
    echo "önce çalışan Terminal penceresinde Ctrl+C ile durdurabilirsin."
    pause_and_exit 0
  fi
fi

if [ ! -x "$VP_BIN" ]; then
  echo "HATA: Vite+ (vp) bulunamadı: $VP_BIN"
  echo "Çözüm: Bir AI ajanına veya terminale Vite+ kurulumunu kontrol ettir."
  pause_and_exit 1
fi

if [ -f "$VP_ENV" ]; then
  # shellcheck disable=SC1090
  . "$VP_ENV"
fi

cd "$SCRIPT_DIR" || {
  echo "HATA: Klasöre geçilemedi: $SCRIPT_DIR"
  pause_and_exit 1
}

echo "[1/2] İzolasyon güvenliği doğrulanıyor (--dry-run)..."
DRY_OUT="$("$VP_BIN" run dev:desktop --home-dir "$CUSTOM_HOME" --dry-run 2>&1)"
DRY_STATUS=$?

if [ "$DRY_STATUS" -ne 0 ]; then
  echo "HATA: Başlatma ön kontrolü başarısız oldu (çıkış kodu: $DRY_STATUS)."
  echo "$DRY_OUT"
  pause_and_exit "$DRY_STATUS"
fi

# Yalnızca gerçek baseDir=... çıktısını birebir doğrula
RESOLVED_BASE="$(print -r -- "$DRY_OUT" | sed -n 's/.*baseDir=//p' | tail -1 | awk '{print $1}')"
if [[ "$RESOLVED_BASE" != "$CUSTOM_HOME" ]]; then
  echo "GÜVENLİK DURDURMASI: Beklenen veri yolu '$CUSTOM_HOME', ancak algılanan '$RESOLVED_BASE'!"
  echo "Orijinal T3 Code verilerini korumak için başlatma iptal edildi."
  echo "$DRY_OUT"
  pause_and_exit 1
fi

echo "OK: Veri klasörü tamamen izole ($RESOLVED_BASE)."
echo "[2/2] Masaüstü penceresi başlatılıyor..."
echo "(İlk çalıştırma Electron indirirken ~1-2 dakika sürebilir.)"
echo "(Tamamen kapatmak için bu Terminal penceresinde Ctrl+C yap — sadece uygulama penceresini kapatmak arka plan motorunu durdurmaz.)"
echo ""

"$VP_BIN" run dev:desktop --home-dir "$CUSTOM_HOME"
RUN_STATUS=$?

# Ctrl+C (SIGINT = 130) veya normal çıkış (0) hata değildir
if [ "$RUN_STATUS" -eq 0 ] || [ "$RUN_STATUS" -eq 130 ]; then
  echo ""
  echo "T3 Code Custom temiz şekilde kapatıldı."
  exit 0
fi

echo ""
echo "Uygulama beklenmedik bir hata ile kapandı (çıkış kodu: $RUN_STATUS)."
pause_and_exit "$RUN_STATUS"
