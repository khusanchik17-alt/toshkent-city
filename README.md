# Toshkent City — ochiq dunyo 3D o‘yini (three.js)

Telefon va kompyuter brauzerida ishlaydigan, uchinchi shaxs kamerali ochiq shahar. Shahar modellari: `assets/models/open_city.glb` va `assets/models/city.glb`.

## Ishga tushirish

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # tayyor o‘yin: dist/ (istalgan statik hostingga qo‘yiladi)
npm test         # trafik, piyodalar va to‘qnashuv sinovlari
npm run models   # asl GLB modellardan o‘yin modellarini qayta yaratish
```

**Telefonda:** kompyuterda `npm run dev`, so‘ng shu Wi-Fi dagi Android telefonda Chrome orqali `http://KOMPYUTER_IP:5173`. `dist/index.html` faylini ikki marta bosib ochib bo‘lmaydi, u server orqali ochiladi.

## Boshqaruv

O‘yin yotiq ekranda ishlaydi: telefon tik ushlansa, tasvir o‘zi yotiq holatga buriladi.

| | Telefon | Kompyuter |
|---|---|---|
| Yurish / yugurish | chap joystick / YUGUR (yoki joystick chetigacha) | WASD / Shift |
| Qarash | ekranning bo‘sh joyini surish | sichqoncha, g‘ildirak — masofa |
| Sakrash | SAKRA | Space |
| Musht | MUSHT | F yoki chap tugma |
| Engashib yurish / o‘tirish | ENGASH / O‘TIR | C / X |
| Salomlashish | SALOM | G |
| Mashinaga o‘tirish / tushish | MASHINA / TUSH | E |
| Haydash | rul (yoki ◀ ▶), GAZ, TORMOZ, QO‘L | WASD, Space — qo‘l tormozi |
| Signal / chiroq | SIGNAL / CHIROQ | H / L |
| Kamera: yaqin, uzoq, ko‘z bilan | KAMERA | V |
| Katta xarita | mini-xaritani bosish | M |
| Pauza, grafika, xarita tanlash | yuqoridagi ⏸ | P yoki Esc |

## Fayllar

- `src/main.ts` — asosiy sikl, qahramon, haydash, kamera
- `src/glbcity.ts` — shahar modeli, daraxt, chiroq, svetofor, to‘siqlar, masofaga qarab yashirish va LOD
- `src/sim.ts` — trafik, svetofor va piyodalar AI (three.js ga bog‘liq emas, `npm test` shuni tekshiradi)
- `src/vehicles.ts` — 8 turdagi mashina · `src/person.ts`, `src/character.ts`, `src/motion.ts` — odam tanasi, yurish, yugurish va harakatlari
- `src/touch.ts`, `src/hud.ts`, `src/ui.ts` — telefon tugmalari, mini-xarita, spidometr, menyu
- `src/screen.ts` — yotiq ekran va o‘lchamlar · `src/sound.ts` — signal va zarba ovozi
- `src/env.ts`, `src/materials.ts` — osmon, kun/tun, soya, teksturalar
- `tools/optimize_city.mjs`, `tools/extract_rig.mjs` — `assets/models` (asl) → `assets/game` (o‘yin uchun)
- `tools/make_textures.py` — `assets/textures` dagi choksiz tekstura va relyef xaritalarini tayyorlaydi

## Grafika

Past / O‘rta / Yuqori: soya, ko‘rinish masofasi, LOD, mashina va piyodalar soni. FPS 50 dan tushsa, ichki o‘lcham avtomatik kamayadi. Pauza menyusidagi «FPS ko‘rsatish» haqiqiy tezlikni chiqaradi.
