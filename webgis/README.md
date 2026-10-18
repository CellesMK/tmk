# WebGIS Môi trường · Nam Trung Bộ

Mở bằng một máy chủ web cục bộ, không nhấp đúp tệp `.html`:

```bash
cd webgis
python3 -m http.server 8000
# mở http://localhost:8000/WebGis.html
```

Khi mở bằng `file://`, trình duyệt không gửi Referer nên máy chủ ảnh nền OpenStreetMap từ chối ô bản đồ, và liên kết "Chia sẻ" chỉ dùng được trên máy của bạn. Bản đồ nền Đường phố giờ dùng CARTO/Esri trước và tự chuyển máy chủ khi lỗi, nhưng chạy qua `http://` vẫn là cách đúng.

Tệp:
- `WebGis.html`: khung giao diện
- `all-styles.css`: giao diện (token ở `DESIGN_SYSTEM.md`)
- `all-scripts.js`: logic; phần v5 ở cuối tệp (lớp đường nổi, nền tự chuyển nguồn, chia sẻ/in, tab Khí hậu)
- `DESIGN_SYSTEM.md`: quy chuẩn giao diện, mục 9 mô tả v5
