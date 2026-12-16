/* Routine – Xuất câu hỏi ra Word (.docx) để gửi ứng viên làm bổ sung qua email.
 * Chỉ xuất ĐỀ: không bao giờ đưa đáp án, tiêu chí chấm hay dấu hiệu trừ điểm vào file.
 * Chạy được cả trên trình duyệt (window.docx – vendor/docx) lẫn Node (require('docx')) để kiểm thử. */
(function (root) {
  'use strict';
  const F = 'Arial', NAVY = '1F3864', MUTED = '595959';
  const TYPE = { mcq_single: 'Trắc nghiệm 1 đáp án', mcq_multi: 'Trắc nghiệm nhiều đáp án', text: 'Tự luận', code: 'Viết code', file: 'Nộp file' };
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  function build(D, o) {
    const { Document, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, AlignmentType,
      BorderStyle, LevelFormat, HeadingLevel, Footer, PageNumber } = D;
    const W = 9026;   // A4, lề 1 inch
    const run = (text, x) => new TextRun(Object.assign({ text: String(text), font: F, size: 22 }, x || {}));
    const para = (children, x) => new Paragraph(Object.assign({ spacing: { after: 100, line: 300 }, children: children }, x || {}));
    const htmlText = s => String(s == null ? '' : s)
      .replace(/<(br|\/p|\/li|\/h\d|\/tr)[^>]*>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    /** **đậm** và `code` → các TextRun. */
    function inline(s, base) {
      const out = []; const re = /\*\*(.+?)\*\*|`([^`]+)`/g; let m, last = 0; s = String(s);
      while ((m = re.exec(s))) {
        if (m.index > last) out.push(run(s.slice(last, m.index), base));
        if (m[1] != null) out.push(run(m[1], Object.assign({}, base, { bold: true })));
        else out.push(run(m[2], Object.assign({}, base, { font: 'Consolas', size: 20, shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F2F2F2' } })));
        last = re.lastIndex;
      }
      if (last < s.length) out.push(run(s.slice(last), base));
      return out.length ? out : [run('', base)];
    }
    const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' };
    const borders = { top: border, bottom: border, left: border, right: border };
    function mdTable(rows) {
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const data = rows.filter(r => !/^\s*\|[\s\-:|]+\|\s*$/.test(r)).map(cells);
      const n = Math.max.apply(null, data.map(r => r.length));
      const cw = Math.floor(W / n), widths = Array.from({ length: n }, (_, i) => i < n - 1 ? cw : W - cw * (n - 1));
      return new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: widths,
        rows: data.map((r, k) => new TableRow({ tableHeader: k === 0, children: widths.map((w, j) => new TableCell({
          width: { size: w, type: WidthType.DXA }, borders: borders, margins: { top: 60, bottom: 60, left: 100, right: 100 },
          shading: k === 0 ? { type: ShadingType.CLEAR, color: 'auto', fill: 'E8ECF4' } : undefined,
          children: [new Paragraph({ children: inline(r[j] || '', { size: 20, bold: k === 0 }) })] })) })) });
    }
    /** Markdown rút gọn của đề (bảng |…|, gạch đầu dòng, đoạn văn) → khối Word. */
    function md(text) {
      const lines = htmlText(text).replace(/\r/g, '').split('\n'); const out = []; let i = 0;
      const isRow = l => /^\s*\|.*\|\s*$/.test(l), isLi = l => /^\s*[-•]\s+/.test(l), isNum = l => /^\s*\d+[.)]\s+/.test(l);
      while (i < lines.length) {
        const l = lines[i];
        if (isRow(l)) { const rows = []; while (i < lines.length && isRow(lines[i])) rows.push(lines[i++]); out.push(mdTable(rows)); out.push(para([], { spacing: { after: 60 } })); }
        else if (isLi(l)) out.push(new Paragraph({ numbering: { reference: 'bul', level: 0 }, spacing: { after: 60, line: 290 }, children: inline(lines[i++].replace(/^\s*[-•]\s+/, '')) }));
        else if (isNum(l)) { const m = lines[i++].match(/^\s*(\d+[.)])\s+(.*)$/); out.push(para([run(m[1] + ' ')].concat(inline(m[2])), { indent: { left: 400, hanging: 300 }, spacing: { after: 60, line: 290 } })); }
        else if (!l.trim()) i++;
        else out.push(para(inline(lines[i++])));
      }
      return out;
    }
    const h1 = t => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: t, font: F })] });
    const label = t => para([run(t, { bold: true, color: MUTED, size: 20 })], { spacing: { before: 120, after: 60 }, keepNext: true });
    const rule = () => new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: NAVY, space: 4 } }, spacing: { after: 160 }, children: [] });
    const dots = '..............................................................';
    const field = (k, v) => para([run(k + ' ', { bold: true }), v ? run(v) : run(dots, { color: '8C8C8C' })]);
    const bullet = c => new Paragraph({ numbering: { reference: 'bul', level: 0 }, spacing: { after: 60, line: 290 }, children: typeof c === 'string' ? inline(c) : c });
    /** Khung trả lời: 1 ô viền cho câu tự luận / code. */
    function answerBox(lines, mono) {
      return new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [W], rows: [new TableRow({ children: [new TableCell({
        width: { size: W, type: WidthType.DXA }, borders: { top: border, bottom: border, left: border, right: border },
        margins: { top: 100, bottom: 100, left: 140, right: 140 },
        children: Array.from({ length: lines }, () => new Paragraph({ spacing: { after: 0, line: 300 }, children: [run('', mono ? { font: 'Consolas' } : {})] })) })] })] });
    }

    const qs = o.questions || [], total = qs.reduce((s, q) => s + (Number(q.max_score) || 0), 0);
    const nos = qs.map(q => q.no);
    const titleNo = qs.length === 1 ? 'Câu ' + nos[0] : qs.length + ' câu';
    const body = [];
    body.push(para([run((o.brand || 'ROUTINE').toUpperCase() + ' · TUYỂN DỤNG', { size: 18, bold: true, color: '7F7F7F' })], { spacing: { after: 40 } }));
    body.push(new Paragraph({ style: 'Title', children: [new TextRun({ text: o.testName + ' · ' + titleNo + (o.supplementary ? ' (làm bổ sung)' : ''), font: F })] }));
    body.push(para([run(qs.length === 1 ? (qs[0].section || '') + (qs[0].title ? ' · ' + qs[0].title : '') + ' · ' : 'Gồm các câu ' + nos.join(', ') + ' · ', { color: MUTED }),
      run('Tối đa ' + fmtNum(total) + ' điểm', { bold: true, color: MUTED })]));
    body.push(rule());
    body.push(h1('Thông tin ứng viên'));
    body.push(field('Họ và tên:', o.candidate && o.candidate.name), field('Mã ứng viên:', o.candidate && o.candidate.id),
      field('Thời gian nhận đề:', o.issuedAt), field('Hạn nộp bài:', o.deadline));
    body.push(h1('Hướng dẫn làm bài'));
    if (String(o.instructions || '').trim()) {
      body.push(para([run('Theo hướng dẫn của đề ' + o.testName + ':', { bold: true })]));
      md(o.instructions).forEach(b => body.push(b));
    }
    if (o.supplementary) {
      body.push(para([run('Làm bổ sung qua email:', { bold: true })], { spacing: { before: 140, after: 80 } }));
      body.push(bullet('Các câu dưới đây được gửi để bạn làm bổ sung do bài làm trên hệ thống đã hết giờ. Thời gian làm tính từ lúc nhận đề đến hạn nộp ghi ở trên.'));
      body.push(bullet('Trả lời ngay trong khung "Bài làm" dưới mỗi câu' + (qs.some(q => Number(q.allow_attachment) > 0) ? ', hoặc bằng file riêng (sơ đồ, bảng tính) đính kèm theo giới hạn của từng câu.' : '.')));
      body.push(bullet('Đặt tên file: ' + ((o.candidate && o.candidate.id) || 'MaUngVien') + '_HoTen_' + (qs.length === 1 ? 'Cau' + nos[0] : 'Bosung') + '.docx, rồi gửi lại qua email trước hạn nộp.'));
    }
    if (o.note && String(o.note).trim()) { body.push(para([run('Ghi chú thêm:', { bold: true })], { spacing: { before: 140, after: 80 } })); md(o.note).forEach(b => body.push(b)); }

    qs.forEach((q, k) => {
      body.push(rule());
      body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: k > 0 && qs.length > 1 && (q.type === 'text' || q.type === 'code'),
        children: [new TextRun({ text: 'Câu ' + q.no + (q.title ? '. ' + q.title : ''), font: F })] }));
      const meta = [q.section, TYPE[q.type] || q.type, q.language ? q.language.toUpperCase() : '', 'Tối đa ' + fmtNum(q.max_score) + ' điểm'].filter(Boolean).join(' · ');
      body.push(para([run(meta, { color: MUTED, size: 20 })]));
      if (String(q.context || '').trim()) { body.push(label('Bối cảnh')); md(q.context).forEach(b => body.push(b)); }
      body.push(label('Yêu cầu')); md(q.prompt).forEach(b => body.push(b));
      if (q.type === 'mcq_single' || q.type === 'mcq_multi') {
        body.push(para([run(q.type === 'mcq_multi' ? 'Chọn TẤT CẢ đáp án đúng (phải đúng đủ mới có điểm).' : 'Chọn 1 đáp án.', { italics: true, color: MUTED, size: 20 })]));
        (q.options || []).forEach((op, j) => body.push(para([run('☐  ' + LETTERS[j] + '. ', { bold: true })].concat(inline(op)), { indent: { left: 300 }, spacing: { after: 60 } })));
        body.push(para([run('Đáp án chọn: ', { bold: true }), run('................', { color: '8C8C8C' })], { spacing: { before: 120, after: 120 } }));
      } else {
        body.push(label(q.type === 'code' ? 'Bài làm' + (q.language ? ' (' + q.language.toUpperCase() + ' – ghi rõ phương ngữ)' : '') : 'Bài làm'));
        if (q.type === 'file') body.push(para([run('Gửi file bài làm đính kèm email' + (Number(q.allow_attachment) > 0 ? ' (tối đa ' + q.allow_attachment + ' file).' : '.'), { italics: true })]));
        else body.push(answerBox(q.type === 'code' ? 12 : 14, q.type === 'code'));
        if (q.type !== 'file' && Number(q.allow_attachment) > 0) body.push(para([run('Được đính kèm tối đa ' + q.allow_attachment + ' file (sơ đồ, bảng tính) cùng email.', { italics: true, size: 20, color: MUTED })], { spacing: { before: 80 } }));
      }
    });

    return new Document({
      creator: o.brand || 'Routine', title: o.testName + ' – ' + titleNo,
      styles: { default: { document: { run: { font: F, size: 22 } } },
        paragraphStyles: [
          { id: 'Title', name: 'Title', basedOn: 'Normal', run: { font: F, size: 34, bold: true, color: NAVY }, paragraph: { spacing: { before: 0, after: 80 }, keepNext: true } },
          { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: F, size: 26, bold: true, color: NAVY }, paragraph: { spacing: { before: 200, after: 100 }, keepNext: true, outlineLevel: 0 } }] },
      numbering: { config: [{ reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 280 } } } }] }] },
      sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1440, right: 1440 } } },
        footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [
          run(o.testName + ' · ' + titleNo + ' · Trang ', { size: 16, color: '7F7F7F' }), new TextRun({ children: [PageNumber.CURRENT], font: F, size: 16, color: '7F7F7F' })] })] }) },
        children: body }] });
    function fmtNum(n) { n = Number(n) || 0; return String(n).replace('.', ','); }
  }

  /* ======================= Báo cáo KẾT QUẢ (nội bộ) ======================= */
  const LEVEL = { 1: 'Cơ bản', 2: 'Nâng cao', 3: 'Chuyên sâu' };
  const REASON = { submit: 'Tự bấm nộp', auto_timeout: 'Hết giờ, hệ thống tự nộp', group_changed: 'Đóng khi đổi nhóm', archived: 'Đóng khi lưu trữ' };
  /**
   * Báo cáo kết quả 1 lượt làm bài: điểm tổng, theo phần, theo mức độ, nhận xét tổng, hành vi,
   * bảng trắc nghiệm và chi tiết câu tự luận/code (bài làm + điểm + nhận xét người chấm).
   * o = { brand, test:{name,id}, candidate:{name,id,email}, attempt:{…}, review, items[], opts:{prompt,answers,key,rubric,review,behavior,scope}, exportedBy, exportedAt }
   */
  function buildResult(D, o) {
    const { Document, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, AlignmentType,
      BorderStyle, LevelFormat, HeadingLevel, Footer, Header, PageNumber, ExternalHyperlink } = D;
    const W = 9026, op = o.opts || {}, a = o.attempt || {}, ev = a.events || {};
    const run = (t, x) => new TextRun(Object.assign({ text: String(t == null ? '' : t), font: F, size: 21 }, x || {}));
    const para = (ch, x) => new Paragraph(Object.assign({ spacing: { after: 80, line: 290 }, children: ch }, x || {}));
    const num = n => n == null || n === '' || isNaN(n) ? '—' : String(Math.round(Number(n) * 10) / 10).replace('.', ',');
    const pct = (x, m) => m ? Math.round(x / m * 100) + '%' : '—';
    const dt = iso => { if (!iso) return '—'; const d = new Date(iso); if (isNaN(d)) return String(iso);
      const p2 = n => String(n).padStart(2, '0'); return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ' ' + p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear(); };
    const mins = m => { m = Math.max(0, Math.round(m)); return m < 60 ? m + ' phút' : Math.floor(m / 60) + ' giờ' + (m % 60 ? ' ' + String(m % 60).padStart(2, '0') + ' phút' : ''); };
    const htmlText = s => String(s == null ? '' : s)
      .replace(/<(br|\/p|\/h\d|\/tr|\/div)[^>]*>/gi, '\n').replace(/<\/li>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    const bd = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' }, borders = { top: bd, bottom: bd, left: bd, right: bd };
    function cell(content, w, x) {
      x = x || {};
      const kids = Array.isArray(content) ? content : [para([run(content, { bold: !!x.bold, color: x.color, size: x.size || 20 })], { alignment: x.align, spacing: { after: 0 } })];
      return new TableCell({ width: { size: w, type: WidthType.DXA }, borders: borders, margins: { top: 60, bottom: 60, left: 100, right: 100 },
        shading: x.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: x.fill } : undefined, children: kids });
    }
    function grid(widths, head, rows, x) {
      x = x || {};
      return new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: widths, rows:
        (head ? [new TableRow({ tableHeader: true, children: head.map((h, j) => cell(h, widths[j], { fill: NAVY, bold: true, color: 'FFFFFF', align: j && x.alignRight && j >= x.alignRight ? AlignmentType.RIGHT : undefined })) })] : [])
          .concat(rows.map((r, k) => new TableRow({ children: r.map((v, j) => cell(v, widths[j], { fill: x.keyCol && j === 0 ? 'F2F4F8' : (k % 2 && !x.keyCol ? 'F7F8FA' : undefined), bold: x.keyCol && j === 0,
            align: j && x.alignRight && j >= x.alignRight ? AlignmentType.RIGHT : undefined })) }))) });
    }
    const h1 = t => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: t, font: F })] });
    const h2 = t => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: t, font: F })] });
    const label = t => para([run(t, { bold: true, color: MUTED, size: 19 })], { spacing: { before: 100, after: 40 }, keepNext: true });
    const bullet = t => new Paragraph({ numbering: { reference: 'bul', level: 0 }, spacing: { after: 40, line: 280 }, children: [run(t)] });
    const textBlock = (t, mono) => htmlText(t).replace(/\r/g, '').split('\n').filter((l, i, arr) => l.trim() || (i && arr[i - 1].trim()))
      .map(l => para([run(l || ' ', mono ? { font: 'Consolas', size: 18 } : {})], { spacing: { after: mono ? 0 : 60, line: mono ? 250 : 290 } }));
    const box = (children, fill) => new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [W], rows: [new TableRow({ children: [new TableCell({
      width: { size: W, type: WidthType.DXA }, borders: borders, margins: { top: 80, bottom: 80, left: 140, right: 140 },
      shading: fill ? { type: ShadingType.CLEAR, color: 'auto', fill: fill } : undefined, children: children.length ? children : [para([run('')])] })] })] });

    const items = (o.items || []).map((q, i) => Object.assign({}, q, { no: i + 1 }));
    const isMcq = q => q.type === 'mcq_single' || q.type === 'mcq_multi';
    const scoreOf = q => isMcq(q) ? q.auto_score : q.manual_score;
    const ungraded = items.filter(q => !isMcq(q) && (q.manual_score == null || q.manual_score === ''));
    const total = Number(a.total_score) || 0, max = Number(a.max_score) || items.reduce((s, q) => s + (Number(q.max_score) || 0), 0);
    const pickLetters = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean).join(', ') || '—';
    const used = a.started_at && a.submitted_at ? (new Date(a.submitted_at) - new Date(a.started_at)) / 60000 : null;
    const given = a.started_at && a.deadline_at ? (new Date(a.deadline_at) - new Date(a.started_at)) / 60000 : null;

    const body = [];
    body.push(para([run('BÁO CÁO KẾT QUẢ BÀI TEST · NỘI BỘ – KHÔNG GỬI ỨNG VIÊN', { size: 17, bold: true, color: 'C00000' })], { spacing: { after: 40 } }));
    body.push(new Paragraph({ style: 'Title', children: [new TextRun({ text: (o.candidate.name || o.candidate.id) + ' · ' + o.test.name, font: F })] }));
    body.push(para([run('Tổng điểm ', { color: MUTED }), run(num(total) + ' / ' + num(max), { bold: true, size: 28, color: NAVY }), run('  (' + pct(total, max) + ')', { color: MUTED }),
      run(a.graded_at ? '   ·   Đã chấm xong' : '   ·   ĐANG CHẤM (điểm nháp)', { bold: true, color: a.graded_at ? '2E7D32' : 'B45309', size: 19 })], { spacing: { after: 160 } }));

    body.push(h1('1. Thông tin chung'));
    const info = [
      ['Ứng viên', (o.candidate.name || '') + ' · ' + (o.candidate.id || '') + (o.candidate.email ? ' · ' + o.candidate.email : '')],
      ['Bài test', o.test.name + ' (' + o.test.id + ')'],
      ['Bắt đầu', dt(a.started_at)], ['Hạn nộp', dt(a.deadline_at)],
      ['Nộp thực tế', dt(a.submitted_at) + (REASON[a.submit_reason] ? ' · ' + REASON[a.submit_reason] : '')],
      ['Thời gian làm', used == null ? '—' : mins(Math.min(used, a.submit_reason === 'auto_timeout' && given ? given : used)) + (given ? ' / ' + mins(given) + ' được cấp' : '')],
      ['Trắc nghiệm (tự động)', num(a.auto_score)], ['Tự luận & code (người chấm)', num(a.manual_score) + (ungraded.length ? '  · còn ' + ungraded.length + ' câu chưa chấm' : '')],
      ['Trạng thái chấm', a.graded_at ? 'Đã chấm xong · ' + (a.graded_by || '') + ' · ' + dt(a.graded_at) : 'Đang chấm – điểm có thể còn thay đổi']
    ];
    body.push(grid([2900, W - 2900], null, info, { keyCol: true }));

    body.push(h1('2. Điểm theo phần'));
    const secs = []; items.forEach(q => { let s = secs.find(x => x.name === (q.section || '—')); if (!s) secs.push(s = { name: q.section || '—', n: 0, got: 0, max: 0, pend: 0 });
      s.n++; s.max += Number(q.max_score) || 0; const sc = scoreOf(q); if (sc == null || sc === '') s.pend++; else s.got += Number(sc) || 0; });
    body.push(grid([4426, 1100, 2100, 1400], ['Phần', 'Số câu', 'Điểm', 'Tỷ lệ'],
      secs.map(s => [s.name, String(s.n), num(s.got) + ' / ' + num(s.max) + (s.pend ? ' *' : ''), pct(s.got, s.max)]).concat([['Tổng', String(items.length), num(total) + ' / ' + num(max), pct(total, max)]]), { alignRight: 1 }));
    if (secs.some(s => s.pend)) body.push(para([run('* Có câu chưa chấm trong phần này.', { italics: true, size: 18, color: MUTED })]));
    const lv = {}; items.forEach(q => { const k = q.level || 1; lv[k] = lv[k] || { n: 0, got: 0, max: 0, pend: 0 }; lv[k].n++; lv[k].max += Number(q.max_score) || 0; const sc = scoreOf(q); if (sc == null || sc === '') lv[k].pend++; else lv[k].got += Number(sc) || 0; });
    if (Object.keys(lv).length > 1) {
      body.push(h2('Theo mức độ'));
      body.push(grid([4426, 1100, 2100, 1400], ['Mức độ', 'Số câu', 'Điểm', 'Tỷ lệ'], Object.keys(lv).sort().map(k => [LEVEL[k] || ('Mức ' + k), String(lv[k].n), num(lv[k].got) + ' / ' + num(lv[k].max) + (lv[k].pend ? ' *' : ''), pct(lv[k].got, lv[k].max)]), { alignRight: 1 }));
    }

    const rv = o.review;
    if (op.review && rv) {
      body.push(h1('3. Nhận xét tổng'));
      body.push(para([run('Đề xuất: ', { bold: true }), run(rv.recommendation || '—', { bold: true, color: rv.recommendation === 'Đề xuất phỏng vấn' ? '2E7D32' : rv.recommendation === 'Không đạt' ? 'C00000' : 'B45309' }),
        run('   ·   nguồn: ' + (rv.source === 'sheet' ? 'Claude (chat)' : (rv.model || 'AI')) + (rv.at ? ', ' + dt(rv.at) : ''), { color: MUTED, size: 18 })]));
      if (rv.summary) body.push(para([run(rv.summary)]));
      if ((rv.strengths || []).length) { body.push(label('Điểm mạnh')); rv.strengths.forEach(x => body.push(bullet(x))); }
      if ((rv.weaknesses || []).length) { body.push(label('Cần lưu ý')); rv.weaknesses.forEach(x => body.push(bullet(x))); }
      body.push(para([run('Nhận xét do AI hỗ trợ soạn; người chấm chịu trách nhiệm kết luận cuối cùng.', { italics: true, size: 17, color: '8C8C8C' })], { spacing: { before: 80 } }));
    }
    if (op.behavior) {
      body.push(h1((op.review && rv ? '4' : '3') + '. Hành vi làm bài'));
      body.push(grid([4513, 4513], null, [
        ['Rời màn hình', (a.tab_switch_count || 0) + ' lần'],
        ['Tổng thời gian vắng mặt', ev.away_secs ? mins(ev.away_secs / 60) + (used ? ' (' + Math.round(ev.away_secs / 60 / used * 100) + '% thời gian làm)' : '') : '—'],
        ['Lần vắng lâu nhất', ev.longest_away ? mins(ev.longest_away / 60) : '—'],
        ['Dán nội dung vào bài', (ev.paste || 0) + ' lần'],
        ['Cố sao chép / in đề', (ev.copy_blocked || 0) + ' lần']
      ], { keyCol: true }));
      if (rv && rv.integrity_note) body.push(para([run('Ghi chú: ', { bold: true }), run(rv.integrity_note)], { spacing: { before: 100 } }));
    }

    let secNo = 2 + (op.review && rv ? 1 : 0) + (op.behavior ? 1 : 0);
    const mcqs = items.filter(isMcq), opens = items.filter(q => !isMcq(q));
    if (op.scope !== 'open' && mcqs.length) {
      body.push(h1((++secNo) + '. Trắc nghiệm'));
      const right = mcqs.filter(q => Number(q.auto_score) >= Number(q.max_score) && Number(q.max_score) > 0).length;
      body.push(para([run('Đúng ' + right + ' / ' + mcqs.length + ' câu · ' + num(mcqs.reduce((s, q) => s + (Number(q.auto_score) || 0), 0)) + ' / ' + num(mcqs.reduce((s, q) => s + (Number(q.max_score) || 0), 0)) + ' điểm', { color: MUTED })]));
      const wq = op.key ? [700, 3926, 1300, 1300, 1800] : [700, 4726, 1700, 1900];
      body.push(grid(wq, op.key ? ['Câu', 'Chủ đề', 'Đã chọn', 'Đáp án', 'Điểm'] : ['Câu', 'Chủ đề', 'Đã chọn', 'Điểm'],
        mcqs.map(q => { const ok = Number(q.auto_score) >= Number(q.max_score) && Number(q.max_score) > 0;
          const r = [String(q.no), (q.title || q.question_id) + (q.level > 1 ? ' (' + LEVEL[q.level] + ')' : ''), pickLetters(q.answer)];
          if (op.key) r.push(pickLetters(q.answer_key));
          r.push((ok ? '✓ ' : (q.answer ? '✗ ' : '– ')) + num(q.auto_score) + ' / ' + num(q.max_score)); return r; }), { alignRight: op.key ? 4 : 3 }));
    }
    if (opens.length) {
      body.push(h1((++secNo) + '. Tự luận & code'));
      opens.forEach(q => {
        const sc = q.manual_score;
        body.push(h2('Câu ' + q.no + '. ' + (q.title || q.question_id) + '  —  ' + (sc == null || sc === '' ? 'chưa chấm' : num(sc)) + ' / ' + num(q.max_score) + ' điểm'));
        body.push(para([run([q.section, q.language ? q.language.toUpperCase() : '', LEVEL[q.level] || ''].filter(Boolean).join(' · '), { color: MUTED, size: 18 })], { keepNext: true }));
        if (op.prompt) { body.push(label('Đề bài')); textBlock(q.prompt).forEach(b => body.push(b)); }
        if (op.answers) {
          body.push(label('Bài làm của ứng viên'));
          const blank = !htmlText(q.answer).trim();
          body.push(box(blank ? [para([run('(Bỏ trống)', { italics: true, color: '8C8C8C' })])] : textBlock(q.answer, q.type === 'code'), q.type === 'code' ? 'F7F7F7' : undefined));
          (q.attachments || []).forEach(f => {
            const id = /^[A-Za-z0-9_-]{10,}$/.test(String(f.id || '')) ? f.id : '';   // chỉ nhận ID Drive hợp lệ
            const meta = f.size ? ' (' + Math.round(f.size / 1024) + ' KB)' : '';
            const kids = [run('📎 ', { size: 18 })];
            const link = (url, text, sz) => new ExternalHyperlink({ link: url, children: [run(text, { size: sz || 18, color: '1155CC', underline: {} })] });
            kids.push(run((f.name || 'file') + meta + '   ', { size: 18 }));
            if (id && o.adminUrl) kids.push(link(o.adminUrl + '#grade/' + encodeURIComponent(o.candidate.id) + '/' + encodeURIComponent(o.test.id) + '/file/' + id, 'Tải qua webapp'), run('  ·  ', { size: 18, color: MUTED }));
            if (id) kids.push(link('https://drive.google.com/file/d/' + id + '/view', 'Mở trên Drive'));
            body.push(para(kids, { spacing: { before: 60, after: 0 } }));
          });
          if ((q.attachments || []).length) body.push(para([run('"Tải qua webapp": đăng nhập trang quản trị là tải được (cần quyền chấm bài). "Mở trên Drive": cần quyền xem thư mục lưu bài nộp.', { italics: true, size: 16, color: '8C8C8C' })], { spacing: { before: 20, after: 60 } }));
        }
        body.push(label('Nhận xét của người chấm'));
        body.push(box(String(q.grader_note || '').trim() ? textBlock(q.grader_note) : [para([run('(Chưa có nhận xét)', { italics: true, color: '8C8C8C' })])], 'FFF8E6'));
        if (op.rubric && (q.rubric_expected || q.rubric_redflags)) {
          if (q.rubric_expected) { body.push(label('Tiêu chí chấm')); textBlock(q.rubric_expected).forEach(b => body.push(b)); }
          if (q.rubric_redflags) { body.push(label('Dấu hiệu trừ điểm')); textBlock(q.rubric_redflags).forEach(b => body.push(b)); }
        }
      });
    }
    body.push(para([run('Xuất bởi ' + (o.exportedBy || '') + ' lúc ' + dt(o.exportedAt) + ' · ' + (o.brand || 'Routine') + ' Recruitment Test', { size: 16, color: '8C8C8C' })], { spacing: { before: 240 } }));

    return new Document({
      creator: o.brand || 'Routine', title: 'Kết quả ' + o.test.name + ' – ' + (o.candidate.name || o.candidate.id),
      styles: { default: { document: { run: { font: F, size: 21 } } },
        paragraphStyles: [
          { id: 'Title', name: 'Title', basedOn: 'Normal', run: { font: F, size: 32, bold: true, color: NAVY }, paragraph: { spacing: { before: 0, after: 60 }, keepNext: true } },
          { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: F, size: 26, bold: true, color: NAVY }, paragraph: { spacing: { before: 260, after: 100 }, keepNext: true, outlineLevel: 0 } },
          { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: F, size: 22, bold: true, color: '262626' }, paragraph: { spacing: { before: 220, after: 40 }, keepNext: true, outlineLevel: 1 } }] },
      numbering: { config: [{ reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 280 } } } }] }] },
      sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1440, right: 1440 } } },
        headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [run('NỘI BỘ – KHÔNG GỬI ỨNG VIÊN', { size: 14, bold: true, color: 'C00000' })] })] }) },
        footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [
          run('Kết quả ' + o.test.name + ' · ' + (o.candidate.id || '') + ' · Trang ', { size: 16, color: '7F7F7F' }), new TextRun({ children: [PageNumber.CURRENT], font: F, size: 16, color: '7F7F7F' })] })] }) },
        children: body }] });
  }
  function exportResult(D, o) { const doc = buildResult(D, o); return typeof window !== 'undefined' && D.Packer.toBlob ? D.Packer.toBlob(doc) : D.Packer.toBuffer(doc); }
  function resultFileName(o) {
    const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
    return ['KetQua', slug(o.candidate.id), slug(o.candidate.name), slug(o.test.id)].filter(Boolean).join('_') + '.docx';
  }

  /** opts → Blob (trình duyệt) hoặc Buffer (Node). */
  function exportDocx(D, opts) {
    const doc = build(D, opts);
    return typeof window !== 'undefined' && D.Packer.toBlob ? D.Packer.toBlob(doc) : D.Packer.toBuffer(doc);
  }
  /** Tên file an toàn: chữ, số, dấu gạch. */
  function fileName(opts) {
    const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const nos = (opts.questions || []).map(q => q.no);
    return [slug(opts.candidate && opts.candidate.id) || 'De', slug(opts.testId), 'Cau_' + (nos.length > 6 ? nos.slice(0, 6).join('-') + '_va_' + (nos.length - 6) + '_cau' : nos.join('-'))].filter(Boolean).join('_') + '.docx';
  }
  const api = { exportDocx, fileName, exportResult, resultFileName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RTExport = api;
})(typeof window !== 'undefined' ? window : this);
