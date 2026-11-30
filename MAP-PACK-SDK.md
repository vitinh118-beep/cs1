# HACHIHI COUNTER-STRIKE — MAP PACK SDK (v1.0)

## 1. Nguyên tắc thiết kế
- Mỗi bản đồ là một **Map Pack độc lập** nằm trong thư mục `maps/<map-id>/`.
- Game Core (`world.js`, nhân vật, vũ khí, hitbox, raycast, damage, multiplayer) **không sửa code** khi thêm map mới.
- Mọi đường dẫn tài nguyên trong `map.json` đều tương đối so với thư mục map; chặn đường dẫn `..` hoặc tuyệt đối.

## 2. Cấu trúc một Map Pack chuẩn
```text
maps/
└── map-example/
    ├── map.json
    ├── preview.webp
    ├── scene.glb
    ├── collision.glb
    ├── spawns.json
    ├── lighting.json
    ├── audio/
    ├── textures/
    └── effects/
```

## 3. Quy trình tạo map mới (5 bước)
1. **Dựng cảnh & collision:** Tạo `scene.glb` (môi trường, kiến trúc, đạo cụ tĩnh) và `collision.glb` (hình học va chạm đơn giản, khớp địa hình/tường).
2. **Cấu hình spawn (`spawns.json`):** Khai báo tọa độ `[x, y, z]` và `rotation` cho `teamA` và `teamB` (không chìm dưới đất, không chồng lấn).
3. **Cấu hình ánh sáng & thời tiết (`lighting.json`):** Thiết lập `ambientIntensity`, `sunIntensity`, `sunColor`, `fog`, `shadows`.
4. **Khai báo `map.json`:** Điền `id`, `name`, `version`, `author`, `assets`, `settings`, `features`, `performance`.
5. **Copy & Refresh:** Copy thư mục vào `maps/` (hoặc ngoài `app.asar` trên bản Electron đóng gói), chạy `node client/tools/build-catalog.js` cho bản web tĩnh hoặc nhấn **Refresh Maps** trong game.

## 4. Mẫu có sẵn
- `client/assets/maps/map-template/` — Khuôn mẫu chuẩn để sao chép nhanh.
- `client/assets/maps/map-desert/`, `map-warehouse/`, `map-forest/` — Ba pack mẫu độc lập.
