#!/bin/zsh
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CUSTOM_HOME="$HOME/.t3-custom"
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

if ! echo "$DRY_OUT" | grep -q "$CUSTOM_HOME"; then
  echo "GÜVENLİK DURDURMASI: Dry-run çıktısında $CUSTOM_HOME doğrulanamadı!"
  echo "Orijinal T3 Code verilerini korumak için başlatma iptal edildi."
  echo "$DRY_OUT"
  pause_and_exit 1
fi

if echo "$DRY_OUT" | grep -Eq "$HOME/\.t3/(userdata|dev)"; then
  echo "GÜVENLİK DURDURMASI: Dry-run çıktısında orijinal ~/.t3 yolu algılandı!"
  echo "Başlatma iptal edildi."
  echo "$DRY_OUT"
  pause_and_exit 1
fi

echo "OK: Veri klasörü tamamen izole ($CUSTOM_HOME)."
echo "[2/2] Masaüstü penceresi başlatılıyor..."
echo "(Kapatmak için uygulama penceresini kapatabilir veya burada Ctrl+C yapabilirsin.)"
echo ""

"$VP_BIN" run dev:desktop --home-dir "$CUSTOM_HOME"
RUN_STATUS=$?

if [ "$RUN_STATUS" -ne 0 ]; then
  echo ""
  echo "Uygulama beklenmedik bir hata ile kapandı (çıkış kodu: $RUN_STATUS)."
  pause_and_exit "$RUN_STATUS"
fi
