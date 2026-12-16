# Routine – Hệ thống bài test tuyển dụng (v2)

| Trang | Đường dẫn | Ai dùng |
| --- | --- | --- |
| Làm bài | `https://<tài-khoản>.github.io/<repo>/` | Ứng viên |
| Quản trị | `https://<tài-khoản>.github.io/<repo>/admin.html` | Quản trị viên, người chấm |

## Kiến trúc

| Thành phần | Nơi đặt | Vai trò |
| --- | --- | --- |
| `index.html`, `app.js` | GitHub Pages | Ứng viên: đăng nhập, danh sách bài test trong nhóm, làm bài, tự lưu, đồng hồ |
| `admin.html`, `admin.js`, `admin.css` | GitHub Pages | Quản trị: tài khoản, nhóm bài test, khung giờ làm bài, import, chấm bài, nhật ký |
| `apps-script/Code.gs` | Apps Script gắn với Google Sheet, deploy dạng Web App | API, xác thực, phân quyền, lưu dữ liệu |
| Google Sheet | 8 sheet | Admins · Candidates · Groups · Tests · Questions · Attempts · Responses · Logs |
| Google Drive | Thư mục riêng tư `Routine Recruitment Test – Uploads` | File ứng viên đính kèm |

## Phân quyền

| Vai trò | Được làm |
| --- | --- |
| **Quản trị viên (ADMIN)** | Toàn quyền: ứng viên, mật khẩu, nhóm bài test, khung giờ, gia hạn, cho làm lại, import, bật/tắt bài test, chấm bài, quản lý tài khoản quản trị, nhật ký |
| **Người chấm (GRADER)** | Xem tổng quan, ứng viên, bài test, nhóm; xem và chấm bài, tải file đính kèm |
| **Ứng viên** | Chỉ thấy các bài test thuộc nhóm được gán, trong khung giờ được mở |
| **Chủ Google Sheet** | Tạo ADMIN đầu tiên; cấp lại mật khẩu khẩn cấp cho tài khoản quản trị |

Token của ứng viên và token quản trị tách biệt: token này không gọi được API của vai trò kia.

## Cài đặt lần đầu

### 1. Backend (Apps Script)
1. Mở Google Sheet `Routine – Recruitment Test DB` → **Extensions → Apps Script**.
2. Thay toàn bộ code bằng `apps-script/Code.gs` → Lưu.
3. **Project Settings → Time zone**: chọn `(GMT+07:00) Bangkok, Hanoi, Jakarta`.
4. Chạy hàm `setup` → cấp quyền → tải lại Sheet.
   - Nếu sheet nào có cấu trúc cũ (v1), hệ thống đổi tên sheet đó thành `*_v1_backup` rồi tạo sheet mới. Bài test đã import (Tests, Questions) được giữ nguyên.
5. Trong Sheet, vào menu **🧪 Bài test → 2. Tạo tài khoản quản trị đầu tiên** → nhập tên đăng nhập.
   - Mật khẩu tạm hiện ra **1 lần**. Lệnh này chỉ chạy được khi chưa có ADMIN nào.
6. **Deploy → New deployment → Web app**, đặt *Execute as: Me* và *Who has access: Anyone*, rồi copy URL.
   - Nếu đã deploy trước đó: vào **Manage deployments → ✏️ → Version: New version** để URL giữ nguyên.

### 2. Frontend (GitHub Pages)
1. Upload các file `index.html`, `app.js`, `admin.html`, `admin.js`, `admin.css`, `style.css`, `config.js`, `import-template.csv` lên repo.
2. Dán URL Web App vào `API_URL` trong `config.js`.
3. Vào **Settings → Pages → Deploy from a branch → main / (root)**.

### 3. Đăng nhập quản trị lần đầu
Đăng nhập bằng mật khẩu tạm tại trang chính (tài khoản quản trị tự chuyển sang `admin.html`). Hệ thống yêu cầu đặt mật khẩu mới ngay — lần đầu không cần nhập lại mật khẩu tạm (tối thiểu 10 ký tự, có cả chữ và số). Sau đó vào **Quản trị viên** để tạo thêm tài khoản; tài khoản mới cũng nhận mật khẩu tạm và phải đổi ở lần đăng nhập đầu.

## Quy trình vận hành

1. **Bài test & Import**: kéo thả file `.xlsx` hoặc `.csv` theo template. Hệ thống kiểm tra từng dòng và hiện kết quả trước; chỉ khi bấm **Import** mới ghi vào hệ thống.
   - Import trùng `test_id` sẽ thay toàn bộ câu hỏi của bài test đó.
   - Hệ thống chặn import nếu đang có người làm dở bài đó.
2. **Nhóm bài test**: tạo nhóm và chọn các bài test theo thứ tự, ví dụ `BA-VONG2` = BA_V1 → ENG1.
3. **Ứng viên → + Thêm ứng viên**: nhập họ tên, tên đăng nhập, nhóm, **Mở từ** và **Hạn chót** (có nút nhanh +1/+3/+7 ngày).
   - Mật khẩu sinh tự động và hiện 1 lần, kèm sẵn nội dung (link, tài khoản, hạn chót) để copy gửi ứng viên.
4. **Theo dõi**: Tổng quan hiện bài chờ chấm, người đang làm, tài khoản bị khoá. Bấm vào ô bài test của ứng viên để xem, **Gia hạn** (cộng phút) hoặc **Cho làm lại từ đầu**.
5. **Chấm bài**:
   - Trắc nghiệm tự chấm; có thể nhập đè điểm.
   - Câu văn bản hiển thị đúng định dạng; câu code hiện nguyên văn; file tải về trực tiếp.
   - **Lưu nháp** để chấm dở. **Lưu & hoàn tất chấm** để đánh dấu đã chấm xong.

## Quy tắc thời gian

| Mốc | Quy tắc |
| --- | --- |
| Mở từ | Trước mốc này ứng viên không đăng nhập được |
| Hạn chót | Sau mốc này không bắt đầu được bài mới. Bài đang làm tự nộp đúng lúc hạn chót |
| Thời lượng bài | Tính từ lúc bấm *Bắt đầu*. Hạn nộp = mốc sớm hơn giữa (bắt đầu + thời lượng) và hạn chót |
| Gia hạn | Cộng 1–240 phút cho một lượt đang làm |
| Dung sai | 60 giây cho mạng chậm khi nộp sát giờ |

### Thời gian làm thực tế (v2.16)
- **Thời gian làm** = Nộp thực tế − Bắt đầu, tính cả lúc rời tab hoặc tắt máy, vì đồng hồ chạy theo máy chủ.
- **Được cấp** = Hạn nộp − Bắt đầu, đã cộng phần gia hạn. Phần gia hạn = Được cấp − thời lượng của đề.
- Bài tự nộp khi hết giờ không cộng thời gian ân hạn, nên tối đa bằng thời lượng được cấp.
- Hiển thị ở: Tổng quan (Bài chờ chấm, Đang làm bài), popup Lượt làm bài, đầu trang Chấm bài.

## Bảo mật

| Hạng mục | Cách xử lý |
| --- | --- |
| Mật khẩu | Ứng viên: 10 ký tự ngẫu nhiên. Quản trị: tự đặt, ≥ 10 ký tự, có chữ và số. Chỉ lưu hash SHA-256 lặp 200 vòng, salt riêng từng người, pepper trong Script Properties |
| Dò mật khẩu | Khoá sau 5 lần sai. Thông báo lỗi giống nhau dù sai tài khoản hay sai mật khẩu |
| Phiên đăng nhập | Token 256-bit. Ứng viên 6 giờ, quản trị 2 giờ, tính từ lần thao tác cuối. Tài khoản bị khoá hoặc vô hiệu mất phiên ngay ở request kế tiếp |
| Dữ liệu nhạy cảm | Đáp án và rubric không gửi cho ứng viên. Hash/salt không bao giờ gửi ra frontend |
| Nội dung ứng viên | Câu trả lời văn bản được lọc bằng DOMPurify trước khi hiển thị ở trang chấm |
| File | Chỉ nhận pdf, docx, xlsx, pptx, csv, txt, png, jpg, drawio, sql, md; tối đa 10 MB/file. Chỉ tải được file nằm trong bài làm |
| Nhật ký | Mọi thao tác quản trị (tạo/sửa tài khoản, cấp mật khẩu, import, chấm, gia hạn…) ghi vào sheet Logs |

**Khẩn cấp:** khi quên mật khẩu hoặc tất cả ADMIN bị khoá, chủ Google Sheet chọn dòng tài khoản ở sheet Admins rồi vào menu **🧪 Bài test → Khẩn cấp: cấp lại mật khẩu quản trị**.

**Không xoá `PEPPER`** trong Script Properties. Nếu xoá, mọi mật khẩu đã cấp sẽ mất hiệu lực.

Giới hạn: Apps Script xử lý tuần tự từng request, phù hợp khoảng 20–30 người thao tác cùng lúc.

## Hiệu năng

| Cơ chế | Tác dụng |
| --- | --- |
| Bộ đệm trong 1 request | Mỗi sheet chỉ đọc tối đa 1 lần cho mỗi thao tác |
| Ghi theo dòng | Các ô thay đổi trên cùng 1 dòng ghi bằng 1 lệnh duy nhất |
| CacheService cho Tests/Groups/Questions | Ứng viên mở bài không phải đọc lại đề từ Sheet. Mọi thay đổi qua trang quản trị tự xoá cache ngay |
| Chỉ số dòng câu trả lời | Tự lưu chỉ đọc 1 dòng + ghi 1 dòng, không quét cả sheet Responses |
| Khoá chỉ cho thao tác ghi | Các màn hình xem của quản trị không phải chờ nhau |
| Bỏ qua lưu trùng | Frontend không gửi lại câu trả lời không thay đổi |

Lưu ý: nếu sửa **trực tiếp trong Google Sheet** các sheet Tests/Groups/Questions (không qua trang quản trị), thay đổi có thể mất tối đa 10 phút mới hiện với ứng viên. Nên sửa đề bằng cách import lại.

`BA_V1_import.csv` và `BA_V2_import.csv` là bản gốc của 2 bài test theo đúng template — dùng để import lại hoặc chỉnh sửa đề.

## Phân loại ứng viên theo mức độ

Mỗi câu có `level` (1 Cơ bản · 2 Nâng cao · 3 Chuyên sâu). Trang chấm bài hiện bảng điểm **nhóm năng lực × mức độ** và xếp loại gợi ý:

| Điều kiện | Xếp loại gợi ý |
| --- | --- |
| Điểm câu Cơ bản < 60% | Chưa đạt nền tảng |
| Cơ bản ≥ 60%, Nâng cao < 50% | Cơ bản |
| Nâng cao ≥ 50%, Chuyên sâu < 50% | Khá |
| Chuyên sâu ≥ 50% | Giỏi |

Điểm cập nhật ngay khi người chấm nhập điểm; khi còn câu tự luận chưa chấm, kết quả ghi "tạm tính".

## Giám sát khi làm bài

Khi ứng viên chuyển tab, thu nhỏ cửa sổ hoặc chuyển sang ứng dụng khác, bài làm bị che mờ kèm thông báo; đồng hồ vẫn chạy và hiện ngay trên lớp che. Quay lại cửa sổ thì bài sáng lại để làm tiếp. Mỗi lần rời màn hình được ghi 1 lần vào `tab_switch_count` và sheet Logs. Mở hộp chọn file để đính kèm không bị tính là rời màn hình.

## Dữ liệu đệm

Sau khi **sửa trực tiếp trong Google Sheet** (không qua trang quản trị) các sheet Tests, Groups, Questions hoặc Candidates, chạy menu **🧪 Bài test → Làm mới dữ liệu đệm** để thay đổi có hiệu lực ngay (nếu không, tối đa 5–10 phút).

## Gián đoạn khi đang làm bài

| Tình huống | Kết quả |
| --- | --- |
| Tải lại trang (F5) | Vào lại đúng bài, giữ nguyên đáp án và hạn nộp, không tạo lượt mới |
| Đóng tab / tắt máy rồi đăng nhập lại | Như trên. Đồng hồ tính theo hạn nộp trên server nên **vẫn chạy khi vắng mặt** |
| Đóng tab ngay sau khi gõ (chưa kịp tự lưu) | Trình duyệt gửi nốt yêu cầu lưu khi đóng trang; đồng thời bản nháp trên máy được khôi phục ở lần vào sau |
| Mất mạng | Báo "Mất kết nối – đã giữ trên máy", tự thử lại mỗi 5 giây và lưu ngay khi có mạng |
| Phiên đăng nhập hết hạn | Về màn hình đăng nhập; đăng nhập lại thì đoạn đang gõ được khôi phục |
| Mở 2 tab / 2 máy | Cùng một lượt, cùng hạn nộp; bản lưu sau cùng được ghi nhận |
| Quay lại khi đã quá hạn | Hệ thống tự nộp (`submit_reason = auto_timeout`), các câu đã lưu vẫn được chấm |

Bản nháp trên máy chỉ dùng cho đúng lượt làm đó (lượt bị đặt lại sẽ không nhận bản nháp cũ) và được xoá sau khi nộp bài.
Lưu ý: bản nháp nằm trong trình duyệt đang dùng. Đổi sang máy khác thì chỉ có phần đã lưu lên server.

## Cấu trúc cột (v2.6)

Sheet **Responses** còn 10 cột: `response_key, candidate_id, test_id, question_id, answer, attachments, updated_at, auto_score, manual_score, grader_note`.
Đã bỏ `type`, `answer_text`, `max_score` (trùng với Questions, code không đọc). Cột `phone` ở Candidates để định dạng văn bản để giữ số 0 đầu.

Nâng cấp từ bản cũ: deploy Code.gs mới **trước**, rồi chạy menu **Cài đặt** để xoá cột thừa. Code mới đọc/ghi theo tên cột nên chạy đúng với cả cấu trúc cũ; chỉ sau khi Cài đặt chuẩn hoá xong mới bật chế độ ghi nhanh theo vị trí cột.

## Nhiều ứng viên làm bài cùng lúc (v2.7)

- Lúc bấm "Bắt đầu", hệ thống tạo sẵn 1 dòng cho mỗi câu (1 lệnh ghi). Mỗi lần lưu sau đó chỉ ghi vào dòng của chính ứng viên, **không phải chờ khoá chung**.
- Mở danh sách bài và vào bài cũng không chờ khoá. Khoá chung chỉ dùng cho: bắt đầu, tải/xoá file, nộp bài, tự nộp khi hết giờ và các thao tác quản trị có ghi.
- Lưu bài chỉ ghi đúng ô thay đổi (`answer`, `updated_at`), không chép đè danh sách file đang tải lên.
- "Đặt lại lượt làm" xoá nội dung dòng thay vì xoá dòng, nên vị trí dòng của người khác không bị dịch.
- Khi máy chủ quá tải, lỗi `BUSY` được giao diện tự thử lại sau 1–3 giây (thời gian ngẫu nhiên để không dồn cùng lúc); bản nháp vẫn giữ trên máy.
- Giới hạn của Apps Script: tối đa 30 lượt chạy đồng thời cho tài khoản chạy web app. Mỗi lần lưu chỉ mất dưới 1 giây, nên số ứng viên làm cùng lúc có thể lên vài chục người.

## Cấu hình (v2.8) – chỉ Quản trị viên

Menu **Cấu hình** trên trang quản trị gồm 3 phần:

| Phần | Nội dung |
| --- | --- |
| Thương hiệu | Tên hiển thị và logo (PNG / JPG / WebP / SVG). Logo được thu nhỏ trên trình duyệt (cao ≤ 120 px) rồi lưu trong Script Properties, không thêm sheet. Hiện ở trang đăng nhập, trang làm bài và trang quản trị. |
| Phân quyền | Ma trận quyền cho vai trò **Tuyển dụng (HR)** và **Người chấm**. Quản trị viên luôn có toàn quyền. Thay đổi có hiệu lực ở thao tác tiếp theo, không cần đăng nhập lại. |
| Phiên bản | Phiên bản giao diện (GitHub) và máy chủ (Apps Script), cấu trúc dữ liệu, Google Sheet đang dùng, API, link trang làm bài, múi giờ. Cuối menu trái luôn hiện số phiên bản; nếu hai bên lệch nhau sẽ có cảnh báo. Trang làm bài không hiện thông tin phiên bản. |

Quyền mặc định:

| Quyền | Tuyển dụng | Người chấm |
| --- | :---: | :---: |
| Xem ứng viên & tiến độ | ✓ | ✓ |
| Thêm / sửa ứng viên, cấp lại mật khẩu, khoá / mở | ✓ | |
| Gia hạn, cho làm lại lượt làm | ✓ | |
| Tạo / sửa nhóm bài test | ✓ | |
| Xem bài test & đề mẫu | ✓ | ✓ |
| Import, bật / tắt bài test | | |
| Chấm bài | | ✓ |
| Xem nhật ký | ✓ | |

## Đổi địa chỉ /test-BA/ → /assessment/

Xem `redirect-test-BA/README.md`. Code không chứa tên repo nên chạy được ở bất kỳ đường dẫn nào.

## Bảo mật (v2.9)

| Lớp | Biện pháp |
| --- | --- |
| Đăng nhập | Mật khẩu băm SHA-256 × 200 vòng + salt riêng + pepper (Script Properties). Sai 5 lần → **tạm khoá đăng nhập mới 15 phút** (không khoá vĩnh viễn, không đá người đang làm bài). Sai tên đăng nhập và sai mật khẩu trả cùng một lỗi, cùng thời gian xử lý, không báo số lần còn lại → không dò được tài khoản. |
| Phiên | Token ngẫu nhiên 256 bit, lưu `sessionStorage` (đóng tab là mất). Cấp lại mật khẩu, tự đổi mật khẩu, vô hiệu tài khoản → **huỷ ngay mọi phiên cũ** (tự đổi mật khẩu thì giữ phiên hiện tại). |
| Phân quyền | Kiểm tra ở máy chủ cho từng thao tác; giao diện chỉ ẩn nút. Ứng viên chỉ thấy bài được giao; token ứng viên và token quản trị không dùng lẫn được. Tải file chỉ cho file thuộc bài làm. |
| Dữ liệu ghi vào Sheet | Chuỗi bắt đầu bằng `= + - @ '` hoặc trông như số / ngày được ghi dạng văn bản → **chặn chèn công thức** (`=IMPORTXML(...)`), giữ nguyên SĐT `09…`, câu trả lời SQL `-- …`, mã băm mật khẩu bắt đầu bằng `+`. |
| Hiển thị bài làm | HTML bài tự luận lọc bằng DOMPurify theo danh sách thẻ cho phép (bỏ ảnh, style, form, script, link không phải http/https). |
| Trình duyệt | Content-Security-Policy: chỉ chạy script của chính trang, chỉ gọi API Apps Script, chặn mã nội tuyến (`onerror=…`). Chống nhúng trang vào iframe. Thư viện (Quill, CodeMirror, DOMPurify, SheetJS) **tự host trong `vendor/`**, lấy nguyên bản từ npm, không phụ thuộc CDN bên ngoài. SheetJS chỉ tải khi import file `.xlsx`. |

Khuyến nghị vận hành:
- **Chỉ chủ sở hữu** được quyền mở Google Sheet: ai có quyền xem Sheet sẽ thấy toàn bộ bài làm và mã băm mật khẩu. Không chia sẻ Sheet, Apps Script hay thư mục file nộp cho người khác; người chấm dùng tài khoản trên trang quản trị.
- Ưu tiên import bằng file `.csv`. SheetJS 0.18.5 (bản cuối trên npm) có lỗi đã công bố khi đọc file Excel được tạo có chủ đích; chỉ quản trị viên mới import, nên chỉ mở file `.xlsx` do chính bạn tạo.
- Deploy Web App: **Execute as: Me**, **Who has access: Anyone**. Bắt buộc như vậy để trang GitHub gọi được; mọi thao tác vẫn cần token đăng nhập.

## AI chấm bài (v2.15)

**Cài đặt (1 lần):**
1. Tạo API key ở console.anthropic.com → API Keys (nạp credit cho tài khoản Anthropic).
2. Cấu hình → **AI chấm bài**: bật, dán API key, chọn model (mặc định `claude-sonnet-5-5`), bấm **Kiểm tra kết nối**.
3. Lần deploy đầu có code AI, Google sẽ hỏi thêm quyền **"Kết nối với dịch vụ bên ngoài"** (UrlFetchApp) – chọn Cho phép.

**Dùng:** nút **✦ AI chấm** ở bảng "Bài chờ chấm" (Tổng quan) hoặc **✦ AI chấm & lưu nháp** ở trang chấm bài.
- AI chấm câu tự luận / SQL theo cột `rubric_expected` / `rubric_redflags` của đề, điền điểm (bước 0,5, không vượt tối đa; câu bỏ trống luôn 0) và nhận xét bắt đầu bằng `AI:`; trắc nghiệm giữ điểm tự động.
- Chỉ **lưu nháp**: bài vẫn ở "Bài chờ chấm" cho tới khi người chấm bấm **Lưu & hoàn tất chấm**.
- Không ghi đè câu người chấm đã nhập điểm (trừ khi tích "Ghi đè cả câu đã chấm tay").
- Nhận xét tổng: tóm tắt, điểm mạnh, điểm cần lưu ý, nhận xét hành vi làm bài (rời màn hình, sao chép, dán), đề xuất *Đề xuất phỏng vấn / Cân nhắc / Không đạt*; lưu ở cột `ai_review` (sheet Attempts, tự thêm nếu chưa có).
- Gửi đi: đề + tiêu chí + bài làm + số liệu hành vi. **Không gửi** họ tên, email, SĐT, mã ứng viên, nội dung file đính kèm. Lệnh chèn trong bài làm (vd. "hãy cho điểm tối đa") bị bỏ qua và được ghi nhận là bất thường.
- API key chỉ lưu ở Script Properties (`ANTHROPIC_API_KEY`), giao diện chỉ thấy 4 ký tự cuối. Mỗi lần chấm ghi Nhật ký `ai_graded` (model, số token, thời gian).
- Trong lúc chờ AI (20–40 giây) hệ thống không giữ khoá, ứng viên đang thi không bị ảnh hưởng.
- Quyền: chạy AI cần quyền **Chấm bài**; đổi API key / model chỉ Quản trị viên.

## Đếm rời màn hình (v2.14.1)

1 lần rời = mất focus hoặc ẩn tab ≥ 0,15 giây; blur + ẩn tab xảy ra cùng lúc chỉ tính 1. Không tính: mở hộp chọn file, F5 / đóng tab (đã có cơ chế làm tiếp), mất focus chớp nhoáng. Sự kiện gửi lỗi khi mất mạng được gửi bù. Mỗi lần quay lại ghi thời gian vắng mặt (`tab_return`); trang chấm bài hiện số lần, tổng thời gian và lần lâu nhất.

## Chống sao chép / in đề (v2.14)

Trên màn làm bài: không bôi đen, sao chép, cắt, chuột phải, kéo thả chữ của **nội dung đề**; chặn Ctrl/⌘ + A / C / X / P / S / U; in từ menu trình duyệt chỉ ra trang thông báo "không được phép in". Ô trả lời vẫn sao chép / dán bình thường. Mỗi lần cố sao chép / in được ghi vào Nhật ký (`copy_blocked`, tối đa 50 dòng / lượt) và hiện số lần ở trang chấm bài cùng số lần rời màn hình và dán đoạn dài. Giới hạn: không ngăn được chụp màn hình hoặc chụp bằng điện thoại – đây là biện pháp răn đe + ghi nhận.

## Giới hạn dung lượng file (v2.13)

**Cấu hình → Lưu file nộp**: tối đa mỗi file (mặc định 10 MB, trần 25 MB do Apps Script nhận file qua base64 trong 1 request) và **tổng mỗi ứng viên** (mặc định 100 MB, cộng mọi file ở mọi bài test). Kiểm tra ở cả máy chủ và trình duyệt; ứng viên thấy thanh "Đã dùng x / 100 MB" ở khung đính kèm (chuyển màu cảnh báo từ 80%). Xoá file sẽ giải phóng dung lượng.

## Thư mục lưu file nộp (v2.12)

Thứ tự áp dụng: **thư mục riêng của bài test** (Bài test & Import → Sửa) → **thư mục chung** (Cấu hình → Lưu file nộp) → **thư mục tự tạo** "Routine Recruitment Test – Uploads". Nhập ID hoặc link Google Drive; thư mục phải được chia sẻ cho tài khoản chủ Apps Script với quyền Người chỉnh sửa. Mỗi ứng viên có 1 thư mục con "C0001 – Họ tên". Đổi thư mục chỉ áp dụng cho file nộp sau đó; file cũ giữ nguyên chỗ. Cấu hình lưu trong Script Properties (UPLOAD_FOLDER_CUSTOM, TEST_FOLDERS), không thêm cột vào Sheet.

## Lưu trữ / xoá ứng viên (v2.11)

- **Lưu trữ** (quyền "Thêm / sửa ứng viên"): ẩn khỏi danh sách mặc định, Tổng quan và các số đếm ở trang Bài test / Nhóm; không đăng nhập được; bài đang làm dở được nộp luôn. Xem lại bằng bộ lọc **Đã lưu trữ**, bấm **Khôi phục** để dùng lại.
- **Xoá vĩnh viễn** (chỉ Quản trị viên, chỉ với ứng viên đã lưu trữ, phải gõ mã để xác nhận): xoá tài khoản, lượt làm, câu trả lời, file nộp (vào thùng rác Drive). Tên đăng nhập được giải phóng; mã ứng viên không bị cấp lại.

## Thang điểm (v2.10)

**Bài test & Import → Thang điểm**: sửa điểm tối đa (bước 0,5) và mức độ của từng câu, có tổng theo phần và theo mức độ cập nhật trực tiếp. Người đang làm bài được chấm theo thang mới khi nộp. Tuỳ chọn **tính lại bài đã nộp**: trắc nghiệm chấm lại theo đáp án; điểm chấm tay quy đổi theo tỉ lệ (vd. 20/30 → 10/15), làm tròn 0,5. Import lại file đề sẽ ghi đè thang điểm.

## Sửa tên, thời lượng, hướng dẫn bài test (v2.9.2)

Trang **Bài test & Import → Sửa** (cần quyền "Import, bật / tắt bài test"). Thời lượng mới áp dụng cho ứng viên bắt đầu sau khi lưu; người đang làm giữ hạn nộp cũ (dùng Gia hạn nếu cần). Import lại file đề sẽ ghi đè các thông tin này.

Phân biệt 2 loại thời gian: **Thời lượng** (ở bài test) = số phút làm bài tính từ lúc bấm Bắt đầu; **Mở từ / Hạn chót** (ở từng ứng viên) = khoảng thời gian được phép bắt đầu và phải nộp. Bài tự nộp khi hết thời lượng hoặc tới hạn chót, tuỳ mốc nào đến trước.

## Đổi nhóm khi ứng viên đang làm dở bài (v2.9.1)

Nếu nhóm mới không có bài ứng viên đang làm, form Sửa ứng viên hiện 2 lựa chọn: **Nộp luôn bài đang làm** (giữ câu đã trả lời để chấm, ghi `submit_reason = group_changed`) hoặc **Huỷ lượt làm dở** (xoá câu trả lời và file của bài đó). Cần quyền "Gia hạn, cho làm lại lượt làm". Nếu nhóm mới vẫn có bài đang làm thì đổi ngay, giữ nguyên lượt làm.

## Tốc độ tải trang (đo trên Chromium, mạng 4G chậm: trễ 150 ms, 1,6 Mbps)

| Màn hình | Thời gian | Dữ liệu tải |
| --- | --- | --- |
| Ứng viên: form đăng nhập | 0,67 s | 19 KB |
| Ứng viên: bấm vào bài → màn làm bài | 0,20 s | 23 KB |
| Quản trị: form đăng nhập | 0,75 s | 39 KB |

Trình soạn thảo (Quill, CodeMirror, ~200 KB) tải ngầm sau khi form đăng nhập đã hiện; thư viện Excel chỉ tải khi import `.xlsx`.
Đường dẫn file có `?v=<phiên bản>` nên sau mỗi lần cập nhật trình duyệt tự lấy bản mới, không cần Ctrl+F5.

## Claude chấm nháp qua Google Sheets (v2.17)
- Song song với nút **✦ AI chấm** (API key). Không tốn phí API.
- Nhắn Claude: "chấm nháp C0005" hoặc "chấm nháp bài chờ" → Claude đọc sheet, ghi 1 dòng/bài vào sheet **Claude_Drafts** (`status = NEW`, `draft_json`).
- Webapp: Tổng quan hiện "✦ Có nháp Claude chưa nhập" + nút **Nhập nháp Claude** (từng bài hoặc tất cả); trang Chấm bài có thanh **Nhập nháp Claude** + ô "Ghi đè".
- Khi nhập: áp đủ quy tắc như API (chặn điểm, bước 0,5, câu trống = 0, giữ câu chấm tay, tiền tố "AI:"), tính lại tổng, lưu nhận xét tổng; bài vẫn ở Bài chờ chấm.
- Trạng thái dòng nháp: NEW → IMPORTED (hoặc SUPERSEDED nếu có nháp mới hơn, ERROR nếu JSON hỏng). Nháp tạo trước thời điểm nộp (lượt cũ trước khi làm lại) bị bỏ qua.

## Giao diện điện thoại (v2.18)
- **Quản trị**: thanh trên 1 dòng gồm nút **☰ + tên trang hiện tại**. Bấm để sổ menu, trong đó có cả tài khoản, Đổi mật khẩu, Đăng xuất, phiên bản. Chọn mục, chạm ra ngoài hoặc Esc thì đóng.
- Bảng dữ liệu hiện thành **thẻ** (nhãn: giá trị). Bảng ma trận (thang điểm, phân loại mức độ, phân quyền) giữ dạng bảng, cuộn ngang.
- Ô số liệu Tổng quan chia 3 cột gọn. Thanh tổng điểm ở trang Chấm bài thấp, nút không xuống dòng.
- **Làm bài**: thanh trên gọn (tên đề, đồng hồ, Nộp bài). Danh sách câu thu thành thanh **"☰ Câu x/y · Đã trả lời a/b ▾"**, bấm để sổ lưới số câu theo phần.
- Đã kiểm tra ở bề ngang 360px và 412px; máy tính giữ nguyên bố cục cũ.

## Xuất câu hỏi ra Word để làm bổ sung (v2.19)
- **Bài test & Import → Xuất .docx**: chọn 1 hoặc nhiều câu (Tất cả / Chỉ tự luận & code / Bỏ chọn), điền họ tên, mã ứng viên, thời gian nhận đề, hạn nộp; hướng dẫn lấy sẵn từ bài test và sửa được cho riêng file này.
- **Chấm bài → Xuất câu làm bổ sung**: tự điền tên và mã ứng viên, **chọn sẵn các câu ứng viên còn bỏ trống**.
- File chỉ chứa **đề**: bối cảnh, yêu cầu, phương án trắc nghiệm, điểm tối đa và khung "Bài làm" dưới mỗi câu. Không có đáp án, tiêu chí chấm hay dấu hiệu trừ điểm.
- File được tạo trên trình duyệt, không lưu lên Drive; Nhật ký ghi `questions_exported` (ai xuất, đề nào, cho ai, câu nào).
- Thư viện `vendor/docx/docx.iife.js` (docx 9.8.1, MIT, ~1,2 MB) và `admin-export.js` chỉ tải khi mở hộp xuất.

## v2.19.1 – Sửa lỗi Ctrl/⌘+S trong ô trả lời
- Trước: ô code ghi "Ctrl/⌘+S để lưu" nhưng bộ chống sao chép lại chặn phím này. Ứng viên thấy cảnh báo "Không được sao chép", nhật ký ghi `copy_blocked: save …`, và phím tắt không lưu (bài vẫn tự lưu sau vài giây).
- Sau: Ctrl/⌘+S trong ô trả lời lưu ngay câu đang làm và không bị ghi nhận. Bấm ngoài ô trả lời (lưu cả trang đề về máy) vẫn bị chặn và ghi nhận.
- Các bản ghi `copy_blocked … save` có từ trước v2.19.1 là báo nhầm, không phải hành vi gian lận.

## v2.19.2 – Trạng thái đang chọn luôn hiển thị
- Hộp "Xuất câu hỏi ra Word": nút lọc khớp với lựa chọn hiện tại (Tất cả / Chỉ tự luận & code / Câu bỏ trống) **giữ nền đen** kể cả khi rê chuột đi chỗ khác. Dòng câu đã tick được tô nền, và danh sách tự cuộn tới câu đầu tiên được chọn.
- Áp dụng cho mọi nhóm nút chọn nhanh (cả nút thời lượng 30/45/60 phút): rê chuột chỉ đậm viền, đang chọn mới có nền đen.

## Xuất kết quả bài test ra Word (v2.20)
- **Chấm bài → "Xuất kết quả .docx"**, hoặc **Ứng viên → popup Lượt làm bài → "Xuất kết quả .docx"** (chỉ hiện với bài đã nộp và tài khoản có quyền chấm).
- Báo cáo **nội bộ**: có dòng "NỘI BỘ – KHÔNG GỬI ỨNG VIÊN" ở đầu trang và đầu mỗi trang.
  1. Thông tin chung: ứng viên, thời gian bắt đầu/hạn/nộp, thời gian làm, điểm trắc nghiệm, điểm tự luận, trạng thái chấm.
  2. Điểm theo phần và theo mức độ (Cơ bản / Nâng cao / Chuyên sâu); dấu * ở phần còn câu chưa chấm.
  3. Nhận xét tổng: đề xuất, tóm tắt, điểm mạnh, cần lưu ý.
  4. Hành vi làm bài: rời màn hình, tổng thời gian vắng (% thời gian làm), lần vắng lâu nhất, số lần dán, cố sao chép.
  5. Bảng trắc nghiệm: đã chọn, đáp án đúng, ✓/✗, điểm.
  6. Tự luận & code: đề, bài làm (code giữ định dạng), file đính kèm, điểm và nhận xét người chấm, tiêu chí chấm (tuỳ chọn).
- Tuỳ chọn: bật/tắt nhận xét tổng, hành vi, bảng trắc nghiệm, cột đáp án, đề bài, bài làm, tiêu chí chấm (mặc định tắt).
- Báo cáo dùng điểm **đã lưu**. Nếu đang sửa điểm mà chưa lưu, hệ thống nhắc bấm Lưu nháp trước.
- Nhật ký ghi `result_exported`. Tên file: `KetQua_<Mã>_<Tên>_<Đề>.docx`.
- (v2.20.1) Mỗi file đính kèm trong báo cáo có 2 link: **Tải qua webapp** (`admin.html#grade/<mã>/<đề>/file/<id>`: đăng nhập là tự tải; máy chủ kiểm tra quyền chấm và file phải thuộc bài nộp) và **Mở trên Drive** (cần quyền xem thư mục lưu bài nộp).

## Tổng quan & lọc (v2.21)
- **Thẻ số liệu bấm được**: *Cần chấm · Đã chấm (mới) · Đang làm bài · Đã nộp* → đổi danh sách bên dưới; thẻ đang chọn giữ nền đen. *Ứng viên · Bị khoá · Bài test · Nhóm* (có ↗) → mở trang tương ứng; Ứng viên/Bị khoá mở sẵn bộ lọc.
- **Bộ lọc**: Bài test + Thời gian (Mọi thời gian · Hôm nay · 7 ngày · 30 ngày · Tháng này · Tháng trước · Tuỳ chọn Từ–Đến). Lọc theo **ngày nộp**; riêng thẻ Đang làm bài lọc theo ngày bắt đầu. Khi đang lọc, thẻ hiện `số đã lọc / tổng`. Thẻ và bộ lọc được nhớ trong phiên làm việc.
- **Danh sách Đã chấm**: điểm (%), rời tab, nhận xét, người chấm + thời gian chấm, nút *Xuất kết quả* và *Xem bài*. **Đã nộp**: gộp chờ chấm + đã chấm, có cột trạng thái chấm.
- **Ứng viên**: thêm lọc **Bài test**. Trạng thái chia nhóm: Tài khoản (Hoạt động / Bị khoá / Vô hiệu) · Bài test (Có bài chờ chấm / **Có bài đã chấm** / Có bài đang làm / Chưa làm bài nào) · Khác (Đã lưu trữ / Tất cả). Hiện số ứng viên khớp lọc; bộ lọc được nhớ.
- Danh sách chờ chấm và đã chấm trên Tổng quan tăng giới hạn từ 20/50 lên 300 bài.
