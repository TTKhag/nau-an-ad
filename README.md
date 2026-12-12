# Bếp thử Quán Âm Dương

Trang web tĩnh để thử công thức nấu của game Quán Âm Dương trên dữ liệu thật của file Excel. Bộ tính chạy hoàn toàn trên trình duyệt và dùng đúng công thức của sheet "Tính độ ngon". Đã đối chiếu 30 tình huống mẫu: điểm, hạng, số phần và lợi nhuận đều khớp với Excel.

## Làm được gì

1. **Nạp công thức:** chọn file Excel (.xlsx) cùng cấu trúc, hoặc dùng file mặc định trong `data/`. Trang tự kiểm tra dữ liệu (vai trò thiếu, nguyên liệu chưa có giá, nền nồi, liều tham chiếu mâu thuẫn với khoảng vị...).
2. **Chọn món:** danh sách món lấy từ sheet Món ăn.
3. **Chuẩn bị nguyên liệu:** nhập số người, bấm "Điền theo công thức chuẩn" rồi chỉnh. Nguyên liệu xếp theo vai trò, có nhãn Bắt buộc, Chuẩn, Tùy chọn.
   - Đổi sang nguyên liệu thay thế (kèm điểm tương thích và hệ số quy đổi).
   - Chỉnh lượng, chọn bước cho vào nồi.
   - Chọn lô trong kho hoặc tự nhập số ngày bảo quản để tính độ tươi.
   - Thêm nguyên liệu ngoài công thức.
4. **Nấu:** mỗi bước chỉnh được lửa (nhỏ hơn, lớn hơn, tự nhập °C) và số phút. Tại mỗi mốc nếm:
   - Bấm **Nếm thử** để xem vị lúc đó và dự báo khi xong.
   - Bấm **Nêm theo gợi ý** để tự thêm gia vị hoặc nước vào đúng bước, có tính giới hạn pha loãng.
5. **Bán:** đặt giá bán, lượng khách quan tâm, số phần muốn bán tối đa.
6. **Kết quả:**
   - Số phần phục vụ được (cho bao nhiêu người), số phần của nồi, điểm nghẽn.
   - Điểm và hạng, lý do bị chặn.
   - Chi phí mỗi phần, giá thị trường, giá khách quen, giá khách sẵn sàng trả, độ hút khách, doanh thu, hao hụt, lợi nhuận.
   - Các bảng chi tiết: hồ sơ vị, vai trò, quy trình, mốc nếm, nguyên liệu, thử giá.
   - Tải kết quả ra file .xlsx hoặc lưu vào lịch sử để so sánh các lần nấu (lưu trong trình duyệt).

## Cấu trúc

```
index.html       giao diện
style.css
app.js           gắn sự kiện giao diện
logic.js         bộ tính (hàm thuần, không đụng giao diện)
parse.js         đọc file Excel thành dữ liệu
vendor/xlsx-0.18.5.mjs   thư viện SheetJS (để sẵn, không cần mạng)
data/cong-thuc-mac-dinh.xlsx   file công thức mặc định
.nojekyll
```

## Chạy trên máy

Trang dùng ES module và tải file Excel mặc định, nên phải mở qua máy chủ web. Mở đúp file `index.html` sẽ không chạy.

- **WAMP:** chép cả thư mục vào `C:\wamp64\www\bep-thu`, rồi mở `http://localhost/bep-thu/`.
- **Python:** trong thư mục này chạy `python -m http.server 8000`, rồi mở `http://localhost:8000`.
- **Node:** `npx serve .`

## Đưa lên GitHub Pages

1. Tạo repository mới và đẩy toàn bộ thư mục này lên nhánh `main` (giữ file `.nojekyll`).
2. Vào Settings → Pages → Source: **Deploy from a branch**, chọn `main` / `(root)`, bấm Save.
3. Sau 1-2 phút, trang có ở `https://<tên-tài-khoản>.github.io/<tên-repo>/`.
4. Muốn đổi bộ công thức mặc định: thay file `data/cong-thuc-mac-dinh.xlsx` (giữ nguyên tên). Khi sửa `app.js` hoặc `style.css`, tăng số `?v=` trong `index.html` để trình duyệt không dùng bản cũ.

## Lưu ý về file Excel tự nạp

- Giữ nguyên tên sheet và thứ tự cột như file mặc định. Trang đọc giá trị đã tính sẵn trong file.
- Sửa trong Excel thì nhớ lưu lại để Excel tính lại công thức trước khi nạp.
- Các tham số ở sheet Tham số được tìm theo đúng chữ ở cột A. Đổi chữ ở cột A thì trang sẽ báo thiếu dòng.
