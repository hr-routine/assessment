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
  const api = { exportDocx, fileName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RTExport = api;
})(typeof window !== 'undefined' ? window : this);
