# Design system v4 "Coastal" · WebGIS Môi trường

Bản v4 giữ token và component v2–v3 (mục 1 đến 7). Mục 8 là phần mới: gom nhóm thao tác, góc cố định trên bản đồ, cửa sổ công cụ, tra cứu tài liệu.

Tài liệu này mô tả bộ quy chuẩn giao diện dùng cho `WebGis.html`, `all-styles.css` và `all-scripts.js` (bản v2, 13/10/2026).

Design token là các biến CSS đặt tên sẵn, ví dụ `--c-ocean-700` là màu xanh biển đậm. Khi cần màu hay khoảng cách, ta gọi tên biến thay vì gõ mã màu. Đổi một biến thì mọi chỗ dùng nó đổi theo, nên giao diện luôn đồng bộ.

## 1. Audit trước khi chuẩn hóa

| Hạng mục | Bản gốc | Bản v2 |
|---|---|---|
| Lớp theme chồng nhau | 3 (tím gradient `#667eea` dùng 50 lần, slate `#263746` 7 lần, xanh lá `#245b4a` 10 lần) | 1 theme "Coastal" đặt cuối file, ghi đè các lớp cũ |
| Mã màu viết tay | 387 lần, 164 màu khác nhau | Phần component mới: 503 lần gọi token, 16 mã màu còn lại (chủ yếu `#fff`) |
| Token định nghĩa | 6 | 84 |
| Cỡ chữ khác nhau | 18 giá trị px | Thang 7 bậc `--fs-2xs` → `--fs-xl` |
| Bo góc khác nhau | 11 giá trị px | 4 bậc `--radius-sm/md/lg/pill` |
| Font | Segoe UI (dễ lỗi dấu tiếng Việt trên một số máy) | Be Vietnam Pro, có font dự phòng hệ thống |

CSS cũ vẫn được giữ để không làm vỡ chức năng. Khối "DESIGN SYSTEM v2" ở cuối `all-styles.css` ghi đè các rule cũ. Từ nay UI mới chỉ được dùng token.

## 2. Token

### Màu thương hiệu và trung tính
| Token | Giá trị | Dùng cho |
|---|---|---|
| `--c-ocean-900` → `--c-ocean-50` | `#082f3b` → `#f1f8f9` | Header, nút chính, viền focus, nền nhạt |
| `--c-sand-500` | `#e0a23b` | Điểm nhấn: tab đang chọn, nút +, con trỏ năm |
| `--c-ink-900/700/500/400` | `#14212b` → `#82909a` | Chữ chính → chữ phụ |
| `--c-line-300/200` | `#cdd7dd`, `#e1e8ec` | Viền, đường kẻ |
| `--c-surface-0/50/100` | `#fff`, `#f7fafb`, `#eef3f5` | Nền thẻ, nền tab, nền trang |

### Màu ngữ nghĩa
| Token | Ý nghĩa |
|---|---|
| `--c-success` / `-bg` | Có dữ liệu, kết luận có số liệu |
| `--c-warning` / `-bg` | Đã chuyển sang năm gần nhất, mục cần kiểm tra |
| `--c-danger` / `-bg` | Lỗi tải, đường xu hướng |
| `--c-info` / `-bg` | Lớp tổng hợp, nhận định sàng lọc |

### Màu nhóm dữ liệu
Mỗi nhóm lớp có một màu cố định. Màu này dùng chung cho viền thẻ lớp, ô màu trong chú giải, thanh độ phủ và nút + trong danh mục. Bảng `environmentalColors` trong JS phải khớp với các token này.

| Token | Nhóm |
|---|---|
| `--cat-imagery` `#2563a8` | Ảnh viễn thám |
| `--cat-ecosystem` `#2f8a4e` | Hệ sinh thái / đa dạng sinh học |
| `--cat-landcover` `#9a7b1c` | Lớp phủ đất |
| `--cat-water` `#0b84a5` | Mặt nước / ngập |
| `--cat-ocean` `#1d4f91` | Biển / đại dương |
| `--cat-hazard` `#c2410c` | Dị thường nhiệt |
| `--cat-weather` `#7a52c7` | Thời tiết / khí hậu |
| `--cat-air` `#8a5a44` | Không khí |
| `--cat-population` `#b8326f` | Dân cư / mật độ |
| `--cat-tide` `#0f8b8d` | Trạm triều |
| `--cat-datum` `#5b4bb3` | Cao độ / độ sâu |

### Màu giai đoạn
Ba giai đoạn cố định giúp nhận ra một lớp đang hiện năm nào chỉ bằng màu.

| Token | Giai đoạn |
|---|---|
| `--phase-1` / `-bg` (vàng đất) | 2000–2009 |
| `--phase-2` / `-bg` (xanh mòng két) | 2010–2019 |
| `--phase-3` / `-bg` (chàm) | 2020–nay |

### Chữ, khoảng cách, hình khối, chuyển động
- Chữ: `--font-sans` (Be Vietnam Pro), `--font-mono` cho công thức. Cỡ `--fs-2xs 10px` → `--fs-xl 18px`. Độ đậm 400/500/600/700.
- Khoảng cách: lưới 4 px, `--space-1` (4) → `--space-6` (24).
- Bo góc: `--radius-sm 6`, `--radius-md 10`, `--radius-lg 14`, `--radius-pill`.
- Đổ bóng: `--shadow-1` (thẻ), `--shadow-2` (lớp nổi trên bản đồ), `--shadow-3` (sidebar, popover).
- Chuyển động: `--dur-fast 120ms`, `--dur-base 200ms`, `--ease-standard`. Tôn trọng `prefers-reduced-motion`.
- Bố cục: `--sidebar-width`, `--statusbar-height`.

## 3. Component

### Nút
| Biến thể | Class | Khi nào dùng |
|---|---|---|
| Chính (lớn) | `.btn.btn-primary` | Hành động chính của một mục |
| Phụ (lớn) | `.btn.btn-secondary` | Xóa, hủy, thao tác phụ |
| Nhỏ | `.environment-small-btn` | Thao tác trong thẻ |
| Nhỏ, chính | `.environment-small-btn.is-primary` | Hành động chính trong thẻ |
| Thêm lớp | `.env-catalog-add` | Nút + trong danh mục, viền theo màu nhóm |

Trạng thái: hover đổi nền, focus có vòng `--focus-ring`, disabled mờ 50%.

### Chip
- `.phase-chip.phase-1|2|3`: nhãn giai đoạn.
- `.stack-chip`: lớp trong bộ đề xuất. `.is-on` là đang bật, `.is-off` (viền đứt) là đã nạp nhưng đang tắt.
- `.cat-swatch`: ô màu nhóm, đặt `--cat-color` trên phần tử cha.

### Huy hiệu độ phủ `.layer-coverage-badge`
| Trạng thái | Class | Ý nghĩa |
|---|---|---|
| Có dữ liệu | `.is-ok` | Ngày đang hiện nằm trong độ phủ |
| Đã chuyển năm | `.is-snapped` | Năm chọn không có dữ liệu, đang hiện ngày gần nhất |
| Tổng hợp | `.is-static` | Lớp tổng hợp nhiều năm (JRC, GEBCO) |
| Chưa biết | `.is-unknown` | Dịch vụ tự thêm, không khai báo độ phủ |
| Cấu hình sẵn | `.is-fallback` (viền đứt) | Không đọc được độ phủ trực tuyến |

### Dòng thời gian độ phủ `.coverage-timeline`
Trục 2000–nay có nền ba giai đoạn. Mỗi lớp là một hàng:
- Thanh liền: khoảng có dữ liệu đọc trực tuyến.
- Thanh sọc: độ phủ cấu hình sẵn.
- Chấm tròn: chuỗi theo mốc năm (GPW).
- Ô viền đen: ngày lớp đang hiện (viền cam nếu đã chuyển năm).
- Vạch đứt màu cát: năm đồng bộ.

### Lớp nổi trên bản đồ
| Component | Vị trí | Nội dung |
|---|---|---|
| `.map-time-badge` | Trên, giữa vùng bản đồ | Năm đồng bộ, giai đoạn, các năm đang hiện |
| `.map-legend` | Dưới phải, trên thanh trạng thái | Lớp đang bật: màu nhóm, ngày/giai đoạn, link thang màu Worldview |
| `.map-statusbar` | Dưới phải | WGS 84, VN-2000/UTM, cao độ, tỷ lệ, zoom, datum, năm, số lớp, mạng, ⓘ chi tiết |

Thanh trạng thái ẩn bớt mục theo `data-priority`: mức 3 ẩn dưới 1760 px, mức 2 ẩn dưới 1100 px. Trên điện thoại chỉ còn tọa độ, cao độ và ⓘ.

### Khối kết luận `.conclusion-block`
| Biến thể | Màu | Nội dung |
|---|---|---|
| `.is-computed` | Xanh lá | Chỉ chứa câu có con số tính từ dữ liệu đã tải |
| `.is-screening` | Xanh dương | Nhận định theo quy tắc, gợi ý so sánh |
| `.is-checks` | Cam | Điều kiện phải kiểm tra trước khi dùng kết quả |

### Khác
- `.monitor-facts`: bảng nhãn/giá trị. Mỗi giá trị có dòng `small` ghi nguồn và datum.
- `.monitor-method`: đoạn "Cách tính", bắt buộc đi kèm mọi con số tổng hợp.
- `.formula-block`: công thức một dòng, nền tối, font mono.
- `.tide-chart`, `.year-bars`: biểu đồ SVG vẽ bằng JS, nền giai đoạn dùng token `--phase-*-bg`.

## 4. Pattern

1. **Thêm lớp từ danh mục.** Bấm + → ứng dụng hỏi độ phủ thời gian (GIBS DescribeDomains) → chọn ngày gần nhất có dữ liệu → nạp lớp → huy hiệu cho biết có chuyển năm hay không.
2. **So sánh theo năm.** Kéo "Thời gian đồng bộ": mọi lớp có thời gian cùng nhảy năm, lớp không có năm đó tự lấy năm gần nhất và chuyển sang huy hiệu cam. Muốn xem một lớp giữa hai năm thì dùng "Swipe hai năm".
3. **Kết luận theo mục đích.** Chọn mục đích → nạp bộ lớp đề xuất → (tùy chọn) phân tích điểm, chuỗi trạm triều, OSM, GBIF → đọc ba khối kết luận.
4. **Ghi nguồn cho mọi số.** Mỗi con số hiển thị kèm nguồn, datum và cách tính. Mục nào chỉ là quy tắc thì đặt trong khối "Nhận định sàng lọc".

## 5. Accessibility
- Tương phản: chữ chính `--c-ink-900` trên `--c-surface-0`. Các nhãn nhỏ dùng `--c-ink-500` trở lên đậm hơn.
- Bàn phím: mọi nút là `<button>`, focus có vòng sáng. Chi tiết thanh trạng thái có `aria-expanded`/`aria-controls`.
- Vùng cập nhật động (`kết luận`, `báo cáo điểm`, `độ phủ`) có `aria-live="polite"`.
- Màu không phải kênh duy nhất: giai đoạn luôn có chữ "2010–2019", trạng thái độ phủ luôn có câu mô tả.

## 6. Quy tắc khi mở rộng
| Nên | Không nên |
|---|---|
| Dùng token có sẵn; thiếu thì thêm token mới vào `:root` | Viết mã màu trực tiếp trong component |
| Thêm lớp mới vào `environmentalCatalog` kèm `reads`, `limits`, `fallback` | Thêm nút preset riêng lẻ trong HTML |
| Ghi rõ nguồn và datum cạnh mọi giá trị cao độ/mực nước | So sánh cao độ khác datum mà không nêu Δ |
| Đặt câu tính từ dữ liệu vào `.is-computed`, câu theo quy tắc vào `.is-screening` | Trộn nhận định và số liệu trong cùng một khối |


## 7. Bổ sung v3

### Khung ứng dụng (tham khảo bố cục cổng WebGIS, không dùng thương hiệu hay mã nguồn của trang nào)
| Vùng | Class | Kích thước | Vai trò |
|---|---|---|---|
| Thanh trên | `.app-topbar` | cao `--topbar-height` 52px (48px trên điện thoại) | Logo, ô tìm kiếm, công cụ nhanh, đăng nhập |
| Thanh mục | `.app-rail` | rộng `--rail-width` 74px | 8 mục: Bản đồ, Lớp dữ liệu, Phân vùng, Giám sát, Tọa độ, Dịch vụ, Chỉ đường, Công cụ |
| Bảng nội dung | `.sidebar` + `.panel-head` | rộng `--panel-width` 384px (340px khi 769–1100px) | Bấm lại mục đang mở để thu gọn (`body.panel-collapsed`) |
| Thông tin điểm | `.identify-panel` | rộng 330px, đặt dưới huy hiệu thời gian | Tọa độ WGS 84/VN-2000, cao độ, vùng, giá trị pixel giải mã |
| Thông báo | `#toast-stack` | góc dưới | Thay `alert()` chặn thao tác |

Trên điện thoại (≤ 768px): thanh mục thành thanh điều hướng dưới, đủ 8 mục không cần cuộn; bảng nội dung thành bottom sheet; chữ thương hiệu ẩn, chỉ còn logo.

### Biểu tượng
Mỗi chức năng một biểu tượng riêng, không dùng chung: Định vị (tâm ngắm), Tọa độ/VN-2000 (lưới), Giám sát (đường xung), Mặt cắt (núi), Đo (bút), Công cụ (cờ lê).

### Component mới
| Component | Class | Ghi chú |
|---|---|---|
| Bảng diện tích vùng | `.zone-table` | Cột Δ dùng `.is-up` / `.is-down` |
| Thanh tiến trình | `#zoning-progress` | Cập nhật theo lô tile và lô cao độ |
| Biểu đồ mặt cắt | `.tide-chart.profile-chart` | SVG, `.profile-area`, `.profile-line` |
| Phiếu điểm khảo sát | `.poi-form` | Thay hai hộp `prompt()`; 6 loại điểm môi trường |
| Nút thêm điểm đang bật | `.fab-btn.is-armed` | Không dùng gradient inline nữa |
| Nút ẩn điểm tìm kiếm | `.popup-remove-search` | Dạng pill nhỏ |

### Quy tắc hiển thị lớp
1. Mặc định chỉ một raster chủ đề hiện (`#exclusive-raster`); vector và trạm luôn được chồng.
2. Lớp ẩn vẫn đồng bộ năm theo thanh thời gian, nên bật lên là đúng năm.
3. So sánh swipe chọn được cả lớp đang ẩn; thoát so sánh trả lại trạng thái hiện/ẩn cũ.
4. Bảng màu vùng (ZONES 0–9) cố định, không đổi theo năm, để hai năm so sánh được bằng mắt.


## 8. Bổ sung v4

### Quy tắc gom nhóm
Một khối nào có hơn 3 thao tác nhỏ thì gom vào một **nhóm lớn** (`details.ui-group`). Tiêu đề nhóm luôn có: biểu tượng, tên, một dòng gợi ý, số đếm (nếu có), mũi tên mở/gập. Mặc định chỉ nhóm cần dùng ngay mới mở.

| Tab | Mở sẵn | Gập sẵn |
|---|---|---|
| Lớp dữ liệu | Lớp đang dùng, Danh mục dữ liệu | So sánh hai lớp/hai năm, Vùng nghiên cứu (AOI), Dữ liệu của tôi & project, Gợi ý phân tích |
| Phân vùng | 3 bước (khu vực → năm → chạy), Kết quả tóm tắt, “Lớp nào có lợi hơn?” | Tùy chọn nâng cao, Diện tích từng vùng, Khu vực ưu tiên, Biến động, Quy tắc & dữ liệu, Thống kê theo xã/phường |
| Giám sát | 2 bước (thẻ mục đích → phân tích), Kết luận có số liệu | Nhận định sàng lọc, Cần kiểm tra, Độ phủ theo giai đoạn, Phân tích tại điểm, Trạm triều, Mặt chuẩn cao độ, GBIF, OSM, Động đất USGS |
| Tài liệu | Từ khóa nhận diện, Tìm kiếm | Danh mục đã lưu, Nguồn dữ liệu & API |
| Công cụ | Lưới 10 ô công cụ | Vẽ, Yêu thích, Xuất điểm |

### Góc bản đồ (mỗi thứ một chỗ cố định)
| Góc | Thành phần | Class |
|---|---|---|
| Trên-trái | Cửa sổ công cụ (Đo đạc, Mặt cắt) | `.map-dock-top-left .tool-window` |
| Trên-phải | Thanh công cụ bản đồ; “Thông tin chi tiết điểm” nằm ngay bên trái | `.map-toolbar`, `.identify-panel` |
| Dưới-trái | Chú giải + thước tỷ lệ | `.dock-left` |
| Dưới-giữa | Thanh thời gian (màu theo 3 giai đoạn) + thông báo ngắn phía trên | `.map-timeline`, `.toast-stack` |
| Dưới-phải | Bản đồ nền | `.basemap-switch` |
| Dải đáy | Tọa độ WGS 84, VN-2000, cao độ, tỷ lệ, ghi công bản đồ | `.map-statusbar` |

Dải dưới dùng lưới `auto 1fr auto` nên chú giải, thời gian và bản đồ nền không bao giờ đè nhau. Trên điện thoại: thời gian chiếm một hàng, chú giải và nền ở hàng dưới; dải dưới ẩn khi bảng chức năng đang mở.

### Cửa sổ công cụ (plugin)
Đầu màu `--c-ocean-800` có biểu tượng, tên, nút ×; thân cuộn được; chân có tối đa 3 nút (nút chính bên trái). Mỗi lúc chỉ mở 1 cửa sổ. Nút trên thanh công cụ có `.is-on` khi cửa sổ của nó đang mở.

| Công cụ | Kiểu | Cách tính |
|---|---|---|
| Đo đạc | Điểm / Tuyến / Đa giác | Chiều dài: Vincenty trên ellipsoid WGS 84. Diện tích: shoelace trong phép chiếu Lambert đồng diện tích (proj4, WGS 84) đặt tâm tại đa giác |
| Mặt cắt | 100 mẫu cao độ dọc tuyến | Đánh dấu: điểm đầu, cao nhất, thấp nhất, dốc nhất |

### Từ khóa → bài báo
- Nguồn từ khóa: lớp đã nạp (trọng số 3 nếu đang bật), 3 vùng lớn nhất của phân vùng, mục đích giám sát, chủ đề OSM, chuỗi trạm triều, công cụ đã dùng (giảm dần theo thời gian).
- Chip `.kw-chip` (đậm = đang chọn). Chip “Việt Nam” màu cát. Câu tìm ghép tối đa 3 từ khóa tiếng Anh.
- OpenAlex trước, lỗi thì tự chuyển Crossref, cả hai lỗi thì đưa liên kết Google Scholar. Tiêu đề bỏ thẻ HTML; chỉ nhận liên kết http/https.
- Công cụ chỉ liệt kê và trích dẫn, không đánh giá nội dung bài.

### Component mới
| Component | Class |
|---|---|
| Bước làm có số | `.wizard`, `.wizard-step`, `.wizard-num` |
| Nút chọn một trong nhiều | `.seg` (`button.is-on`) |
| Thẻ mục đích | `.purpose-tile` |
| Ô trang bắt đầu / ô công cụ | `.start-tile`, `.tool-tile` |
| Công tắc | `.ui-switch`, `.layer-switch` |
| Tóm tắt phân vùng | `.zoning-summary`, `.zone-bar`, `.zone-top-tile`, `.zoning-key-sentence` |
| Thẻ bài báo | `.lit-card`, `.lit-badge.is-oa` |
| Hướng dẫn | `#guide`, `.guide-hint` (chỉ ở tab Bắt đầu) |


## 9. Bổ sung v5

### Thứ tự lớp trên bản đồ (z-index của pane)
| z-index | Pane | Nội dung |
|---|---|---|
| 200 | `basemapPane` | Bản đồ nền: Đường phố, Vệ tinh, Địa hình, Nền xám |
| 410 + thứ tự | `environmental-pane-N` | Lớp dữ liệu (NDVI, IGBP, LST, GeoJSON…) |
| 470 | `referencePane` | **Đường & địa danh nổi**, nhãn Hoàng Sa / Trường Sa |
| 600+ | `markerPane`, `popupPane` | Điểm, popup (mặc định Leaflet) |

Lỗi cũ: đường phố chỉ nằm ở pane 200 nên mọi raster đục (NDVI, lớp phủ) che kín. Lớp tham chiếu ở pane 470 khắc phục việc này.

### Bản đồ nền tự chuyển nguồn (`FailoverTileLayer`)
Một nền có danh sách máy chủ. Nếu máy chủ hiện tại trả lỗi ≥ 4 ô mà chưa ô nào tải được thì chuyển máy chủ kế tiếp và báo bằng toast.

| Nền | Thứ tự máy chủ |
|---|---|
| Đường phố | CARTO Voyager → Esri World Street Map → OpenStreetMap |
| Vệ tinh | Esri World Imagery |
| Địa hình | OpenTopoMap → Esri World Topographic |
| Nền xám | CARTO Positron → Esri Light Gray |

OpenStreetMap để cuối vì `tile.openstreetmap.org` từ chối request không có Referer (mở `WebGis.html` bằng `file://`).

### Đường & địa danh nổi
Ba chế độ trong bảng "Nền" (`#ref-mode`): **Tự động** (hiện khi có raster chủ đề hoặc nền vệ tinh), **Luôn hiện**, **Tắt**. Có công tắc riêng cho đường giao thông, địa danh và độ đậm. Nút trên thanh công cụ có `data-ref-toggle`, `.is-on` khi lớp đang hiện. Huy hiệu `.bm-ref-badge` (“+ Đường”) trên nút Nền.

### Tab Khí hậu
| Phần | Class | Ghi chú |
|---|---|---|
| Chip thành phố | `.climate-chip` (`.is-on`) | 8 thành phố Nam Trung Bộ và Tây Nguyên lân cận |
| Giai đoạn A/B | `.climate-periods`, `.period-tag.is-a/.is-b` | A màu `--c-ink-500`, B màu `--c-sand-500` |
| Dải màu năm | `.climate-stripes` | Thang ±2,5 độ lệch chuẩn quanh chuẩn 1991–2020 |
| Thẻ số | `.climate-kpi` (`.is-up` / `.is-down` khi xu thế có ý nghĩa) | |
| Biểu đồ | `.climate-chart` + `.clim-*` | Nền giai đoạn dùng `--phase-*-bg`, đường xu thế `--c-danger` |
| Bảng so sánh | `.climate-compare` | Dòng `.is-diff` là Δ = B − A |

Màu dữ liệu khí hậu: `--clim-warm`, `--clim-cool` (nhiệt), `--clim-wet`, `--clim-dry` (mưa). Không dùng cho UI khác.

### Cách tính trong tab Khí hậu
1. Chuỗi ngày ERA5 (`models=era5`, không dùng `best_match` vì trộn mô hình IFS từ 2017 làm chuỗi mất đồng nhất) từ Open-Meteo Historical API.
2. Giá trị năm: TB (nhiệt độ), tổng (mưa), lớn nhất (Rx1day), số ngày vượt ngưỡng (Tmax ≥ 35 °C; mưa > 50 mm/24 h). Năm cần ≥ 95 % số ngày; tổng và số ngày quy đổi theo tỷ lệ ngày có số liệu.
3. Xu thế OLS, sai số chuẩn hiệu chỉnh theo n_eff = n(1 − r₁)/(1 + r₁) khi r₁ > 0; Mann–Kendall có hiệu chỉnh giá trị trùng; độ dốc Sen.
4. Hai giai đoạn: kiểm định Welch hai phía, mỗi giai đoạn ≥ 5 năm đủ số liệu.
5. Đã đối chiếu `climStats` với SciPy 1.18 (linregress, kendall/theilslopes, ttest_ind): sai khác < 1e-9.

### Chia sẻ, in, thanh tải
- `shareMapView()` sao chép URL có `#zoom/lat/lng` (leaflet-hash).
- `printMap()` bật `body.is-printing` trước để Leaflet đo đúng khung in, rồi mới gọi `print()`; khổ A4 ngang, có tiêu đề, thời điểm, tâm bản đồ, lớp đang bật, năm đồng bộ.
- `.map-loadbar`: thanh 3 px ở mép trên bản đồ khi còn ô đang tải (trễ 180 ms để không nháy với ô có sẵn trong cache).
