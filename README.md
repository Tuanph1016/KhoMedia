# Kho Media

Web app tiếng Việt để lưu và sắp xếp ảnh meme, hiệu ứng âm thanh và video mẫu. Ảnh hỗ trợ JPG/JPEG, PNG, WebP và GIF. Âm thanh hỗ trợ MP3, WAV, OGG và M4A. Video hỗ trợ lưu tệp MP4, WebM, MOV, M4V và MKV. Khả năng phát phụ thuộc vào định dạng mã hóa mà trình duyệt hỗ trợ. Nếu trình duyệt không phát được một tệp, bạn vẫn có thể tải tệp gốc từ cửa sổ xem video.

## Chạy trên máy

Giải nén toàn bộ gói mã nguồn vào một thư mục, sau đó mở `index.html` trong thư mục đã giải nén bằng Chrome. Có thể dùng ngay khi trạng thái **Sẵn sàng** xuất hiện.

Để chạy qua HTTP, mở terminal trong thư mục chứa `index.html` và chạy lệnh sau nếu máy có Python 3.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Mở [127.0.0.1:8000](http://127.0.0.1:8000/) trong trình duyệt. Bản mở từ tệp, bản chạy qua HTTP và bản GitHub Pages lưu dữ liệu riêng theo địa chỉ.

## Bật GitHub Pages

1. Đưa toàn bộ nội dung thư mục này lên thư mục gốc của repo, gồm `index.html`, `media-folder.svg`, các tệp `.js`, `.css`, `.nojekyll` và thư mục `vendor`.
2. Trong repo, mở **Settings → Pages**. Ở **Build and deployment**, chọn **Deploy from a branch**, nhánh `main` (hoặc nhánh chứa mã) và `/(root)`, rồi bấm **Save**.
3. Mở địa chỉ GitHub Pages hiển thị trong **Settings → Pages**. Với repo dự án, địa chỉ thường có dạng `https://ten-tai-khoan.github.io/ten-repo/`.

[Hướng dẫn GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Dùng thư viện và sao lưu

- Trong **Meme Img**, **Sound Effect** hoặc **Video mẫu**, bấm **Tạo thư mục** rồi bấm tên thư mục để xem các tệp bên trong. Menu `…` cạnh tên thư mục có lệnh đổi tên hoặc xóa. Khi xóa thư mục, tệp bên trong được đưa về **Ngoài thư mục**.
- Bấm vùng kéo thả để chọn nhiều tệp, hoặc thả tệp vào thư mục đang mở. **Chọn thư mục** và kéo thả thư mục đều đọc cả thư mục con. Khi thêm thư mục từ máy, tệp thuộc loại khác sẽ vào **Ngoài thư mục** của thư viện tương ứng.
- Dùng ô tìm kiếm hoặc nhấn **Ctrl + K** để tìm theo tên hiển thị trong thư mục đang mở. Có thể gõ không dấu, ví dụ `mo dau` tìm được `Mở đầu.mp4`. Nhấn **Esc** trong ô tìm kiếm hoặc bấm nút × để hiện lại toàn bộ tệp. Khi có từ khóa, nút **Xóa tất cả** tạm khóa để tránh xóa nhầm tệp bị ẩn.
- Bấm **Dạng lưới** hoặc **Dạng danh sách** phía trên các tệp. Mỗi thư viện nhớ kiểu hiển thị riêng cho đến khi tải lại trang. Trên màn hình rộng, danh sách hiển thị cả dung lượng từng tệp. Tổng dung lượng ở cạnh trạng thái lưu bao gồm cả các tệp trong Thùng rác.
- Bấm ảnh để xem lớn. Trong menu `…`, chọn đổi tên, di chuyển hoặc xóa. Có thể kéo các mục để đổi thứ tự trong cùng một ngăn trên máy tính.
- Dùng **Chuyển thư mục…** trong menu của tệp để chuyển mục đã lưu. Sound Effect hiển thị 4 ô mỗi hàng trên màn hình rộng và tự giảm số cột khi cửa sổ hẹp.
- **Video mẫu** hiển thị 6 ô mỗi hàng trên màn hình rộng và tự giảm số cột khi cửa sổ hẹp. Cả ô xem trước và khung phát đều lấp đầy khung dọc 9:16. Video ngang được cắt hai bên khi hiển thị trong khung dọc. Dùng **Xem nguyên khung** để thấy toàn bộ hình theo tỷ lệ gốc, hoặc **Tải video gốc** để lưu tệp nguyên bản.
- Mục đã xóa có thể **Hoàn tác** ngay hoặc **Khôi phục** từ Thùng rác sau khi mở lại trang. Khi khôi phục, mục trở về ngăn cũ và vị trí gần nhất còn hợp lệ.
- **Xóa tất cả** chuyển các tệp của thư mục đang mở vào Thùng rác sau khi xác nhận. Khi đang ở **Ngoài thư mục**, chỉ các tệp rời trong mục đang xem được chuyển vào Thùng rác. Bấm **Hoàn tác** để khôi phục cả lượt xóa.
- Trong **Thùng rác**, chọn **Tất cả**, **Ảnh**, **Âm thanh** hoặc **Video** để đặt phạm vi. **Khôi phục tất cả** đưa các mục đang lọc về nơi đã lưu. **Xóa tất cả** trong Thùng rác sẽ xóa vĩnh viễn các mục đang lọc sau khi bạn xác nhận.
- **Xuất ZIP** tải bản sao lưu chứa tệp gốc, thư mục, thứ tự và các mục trong Thùng rác. Bấm **Nhập ZIP** rồi chọn trực tiếp tệp ZIP sao lưu, không cần giải nén. Ứng dụng kiểm tra cấu trúc, kích thước và tính toàn vẹn trước khi lưu, đồng thời hỗ trợ ZIP xuất từ phiên bản cũ. Khi thư viện đã có dữ liệu, ứng dụng yêu cầu xác nhận thay thế.
- Media được xử lý ngay trong trình duyệt và lưu dưới dạng Blob bằng IndexedDB, riêng theo hồ sơ trình duyệt và địa chỉ trang. Hai địa chỉ như `localhost` và `127.0.0.1`, hoặc hai đường dẫn repo trên cùng tên miền GitHub Pages, dùng các thư viện riêng. Xuất ZIP trước khi đổi địa chỉ, đổi trình duyệt hoặc xóa dữ liệu trang. Giữ ZIP và media cá nhân trên máy của bạn.

Thư viện [zip.js](https://github.com/gildas-lormeau/zip.js) bản 2.8.54 được đóng kèm trong `vendor` cùng giấy phép để trang xử lý ZIP ngay cả khi không có CDN.
