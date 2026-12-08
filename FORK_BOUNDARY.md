# Fork Boundary & Sync Manifest

Bu dosya, bu kişisel T3 Code fork'unun upstream (`pingdotgg/t3code`) ile çakışmadan ve orijinal T3 Code kurulumunu bozmadan nasıl yönetileceğini tanımlar. Fork üzerinde çalışan her AI ajan önce bu dosyayı okumalıdır.

## Senkronizasyon Durumu

- **Upstream:** `https://github.com/pingdotgg/t3code`
- **Aktif özel dal:** `custom-sidebar`
- **Temiz upstream aynası dalı:** `main` (bu dala asla özel commit atma)
- **Son Senkronize Edilen Tag:** `v0.1.16-nightly.20261208.5927`
- **Son Senkronizasyon Tarihi:** `2026-12-09`

## İzolasyon ve Güvenlik Kuralları

1. **İzole veri yolları (ikisi birlikte yedeklenir):**
   - Backend verisi: `$HOME/.t3-custom` (`--home-dir "$HOME/.t3-custom"` ile zorunlu)
   - Electron renderer profili (`localStorage` / `IndexedDB`): `$HOME/Library/Application Support/t3code-dev` (orijinal Nightly'nin `t3code-v2` profilinden ayrıdır)
2. **Orijinal T3 Code yasak bölgesi:** `$HOME/.t3`, `$HOME/.t3/userdata`, `$HOME/.t3/dev`, `$HOME/Library/Application Support/t3code-v2` ve `/Applications/T3 Code (Nightly).app` dosyalarına doğrudan dokunulmaz, `t3 pair` CLI'ı Nightly DB'sine karşı çalıştırılmaz. **İzinli tek istisna (Aşama 2):** Fork arayüzü, T3 Code'un resmi eşleştirme akışıyla çalışan yerel Nightly sunucusuna yalnızca salt-istemci (client-only) olarak `http://127.0.0.1:3773` üzerinden bağlanabilir (veritabanını yalnızca Nightly açar).
3. **Paylaşılan ajan hesapları:** Fork verileri (thread'ler, DB, ayarlar) izoledir; ancak makinedeki CLI/ACP oturumları (`~/.claude`, `~/.codex`, `agy`) ortak kullanılır.
4. **Temiz kapatma:** Fork `dev:desktop` modunda çalışırken yalnızca uygulama penceresini kapatmak arka plan Vite/Electron süreçlerini durdurmaz; tamamen kapatmak için başlatıcı Terminal penceresinde `Ctrl+C` kullanılmalıdır.
5. **Yasaklı komutlar:**
   - `vp run start:desktop` (varsayılan `~/.t3/userdata` veritabanına bağlanabilir)
   - `vp run dist:desktop:*` (ayrı App ID / profil / hardcoded home uygulanmadan çalıştırılamaz)
   - `git push --force` / `--force-with-lease`
6. **Düzenleme ortamı:** Bu fork üzerinde kod değişikliği ve güncelleme işleri fork'un kendi içinden değil, orijinal T3 Code Nightly veya harici bir terminal üzerinden yapılmalıdır (`dev:desktop` dosya değişince kendini yeniden başlatır).
7. **Veritabanı kuralı:** T3 Code'un SQLite şemasına asla kolon/tablo eklenmez. Özel sidebar organizasyon verisi (klasörler, gruplar, sıralama) ayrı bir katmanda, `environmentId + threadId` anahtarıyla ve JSON dışa aktarım destekli saklanır.

## İzinli Özel Dosyalar (Fork'a Ait)

Bu dosya ve klasörler yalnızca bu fork'a aittir; upstream güncellemelerinde korunur:

- `FORK_BOUNDARY.md` (bu dosya)
- `T3 Custom Baslat.command` (çift tıklanabilir macOS başlatıcısı)
- `apps/web/src/custom-sidebar/**` (aktif sidebar gün grupları, akordeon raf durumu ve birim testleri)

## İzinli Upstream Kanca Dosyaları (Minimal Temas)

Upstream dosyalarda yalnızca aşağıdaki minimal noktalara dokunulabilir. Bunun dışında bir upstream dosyasında çakışma çıkarsa otomatik varsayım yapma, dur ve bildir:

- `apps/desktop/src/window/DesktopWindow.ts` (`dev:desktop` açılışında otomatik DevTools penceresini yalnızca `T3CODE_OPEN_DEVTOOLS=1` verildiğinde açar; değer `effect/Config` ile okunur, `process.env` ile değil — `processEnvInEffect` kuralı)
- Aktif sidebar akordeon + gün gruplama + özel section kancaları (Boring Sidebar'a dokunmadan, stok `SidebarThreadRow` ve `CollapsibleSectionHeader` yeniden kullanılarak; aktif raflar tarih sıralı olduğundan manuel Active içi sıralama devre dışıdır):
  - `apps/web/src/components/Sidebar.tsx` (`useCustomActiveShelves` çağrısı, katlanabilir `Pinned`, özel section'lar + sağ-tık `Move to section` menüsü, `Working`, bold `Today`, `<CustomSectionNameDialogHost />`)
  - `apps/web/src/components/Sidebar.logic.ts` (tarih/section marker tipleri + `Working` drop koruması + `planSidebarThreadDrop`'taki `activeTimeOrdered` seçeneği; upstream v0.1.15'te Active'i elle sıralanabilir yaptı, fork tarih gruplarında bunu kapalı tutar)
  - `apps/web/src/components/Sidebar.drag.ts` (özel section'lar + üstteki `Working` rafı + 32px `Pinned` başlığı + katlı başlıkları koruyan projeksiyon)
  - `apps/web/src/components/sidebar/SidebarListMarkers.tsx` (`SidebarSectionHeader` için `pinned-header`, `date-*`, `custom-section:*`, `prominent` ve `onContextMenu` desteği; `prominent` başlık kalın + `custom-sidebar/HighlighterLabel` fosforlu kalem vurgusu alır — Pinned, Working, Today)
  - `apps/web/src/components/ui/collapsible-section-header.tsx` (`strong` tonu — bold `Today` başlığı için)
  - `apps/web/src/i18n/translations/*.json` (özel sidebar etiketlerinin minimal katalog girişleri)

## Güncelleme Yöntemi

Güncelleme için yerel `t3code-fork-sync` skill'ini kullan:

1. Fork'un kapalı olduğunu `$HOME/.t3-custom/userdata/dev-runner-owner.txt` PID kontrolüyle doğrula.
2. Kod tag'i (`backup/pre-sync-...`) + `$HOME/.t3-custom` + `t3code-dev` yedeklerini al.
3. Geçici `sync/` worktree'sinde hedeflenen Nightly tag'ini merge et.
4. Upstream sidebar diff kontrolü yap (`Sidebar*`, `AppSidebarLayout.tsx`).
5. `vp i`, yalnızca fork dosyalarına hedefli kontroller (format/lint, web+desktop tip kontrolü, i18n, fork testleri; `check:changed` değil — upstream merge'ünde tüm monorepo testlerini seçip zaman aşımına uğrar), `@t3tools/web` build ve geçici `--home-dir` ile birebir `baseDir=` izolasyon kontrolünü geçir.
6. Ancak hepsi geçerse `custom-sidebar` dalına al.

### Bilinen upstream test hataları (fork'tan bağımsız)

Bu Mac'te upstream'in kendi kodunda 4 Git testi başarısız olur; fork `apps/server`'a dokunmaz, bunları düzeltmeye çalışma:

- `GitVcsDriver.test.ts` → `checkpoint bulk staging cleans operation-owned packs after {interrupt,timeout,success}`: test, Git'in büyük dosya paketini belirli bir anda oluşturmasını bekliyor; bu makinedeki yeni Git (Homebrew 2.56 / Apple 2.54) zamanlamasıyla tutmuyor.
- `GitVcsDriverCore.test.ts` → `runs background Git in its own lane…`: sıraya bağlı (flaky); dosya tek başına çalışınca geçer.
