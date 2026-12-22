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

| | Telefon | Kompyuter |
|---|---|---|
| Yurish / yugurish | chap joystick / YUGUR (yoki joystick chetigacha) | WASD / Shift |
| Kamera | ekranning bo‘sh joyini surish | sichqoncha, g‘ildirak — masofa |
| Sakrash | SAKRA | Space |
| Mashinaga o‘tirish / tushish | O‘TIR / TUSH | E |
| Haydash | rul (yoki ◀ ▶), GAZ, TORMOZ | WASD, Space — qo‘l tormozi |
| Pauza, grafika, xarita | yuqoridagi ⏸ | P yoki Esc |

## Fayllar

- `src/main.ts` — asosiy sikl, qahramon, haydash, kamera
- `src/glbcity.ts` — shahar modeli, daraxt, chiroq, svetofor, to‘siqlar, masofaga qarab yashirish va LOD
- `src/sim.ts` — trafik, svetofor va piyodalar AI (three.js ga bog‘liq emas, `npm test` shuni tekshiradi)
- `src/vehicles.ts` — 8 turdagi mashina · `src/person.ts`, `src/character.ts` — odam tanasi va animatsiyalari
- `src/touch.ts`, `src/hud.ts`, `src/ui.ts` — telefon tugmalari, mini-xarita, spidometr, menyu
- `src/env.ts`, `src/materials.ts` — osmon, kun/tun, soya, teksturalar
- `tools/optimize_city.mjs`, `tools/extract_rig.mjs` — `assets/models` (asl) → `assets/game` (o‘yin uchun)

## Grafika

Past / O‘rta / Yuqori: soya, ko‘rinish masofasi, LOD, mashina va piyodalar soni. FPS 50 dan tushsa, ichki o‘lcham avtomatik kamayadi. Pauza menyusidagi «FPS ko‘rsatish» haqiqiy tezlikni chiqaradi.
