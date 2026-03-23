const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const QRCode = require('qrcode');

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const PAGE_PADDING = 52;
const CONFERENCE_TITLE = 'NEC Pre Conference 2026';
const BILL_TITLE = 'Payment Bill';
const ORGANIZATION_NAME = 'National Engineering College';
const LOGO_SOURCE_PATH = path.resolve(__dirname, '../../frontend/src/assets/logo.png');

const COLORS = Object.freeze({
  navy: [15, 23, 42],
  slate: [71, 85, 105],
  text: [17, 24, 39],
  muted: [100, 116, 139],
  line: [203, 213, 225],
  card: [248, 250, 252],
  cardAlt: [241, 245, 249],
  accentSoft: [224, 242, 254],
  success: [22, 163, 74],
  warning: [217, 119, 6],
  danger: [220, 38, 38],
  white: [255, 255, 255],
});

let cachedLogoImage = undefined;
let cachedLogoBuffer = undefined;

const sanitizeText = (value) =>
  String(value ?? '')
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const escapePdfText = (value) =>
  sanitizeText(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

const toPdfNumber = (value) => {
  const number = Number(value || 0);
  if (!Number.isFinite(number)) return '0';
  return number.toFixed(2).replace(/\.00$/, '');
};

const toPdfColor = (rgb) =>
  rgb
    .map((channel) => {
      const normalized = Math.max(0, Math.min(255, Number(channel || 0))) / 255;
      return normalized.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') || '0';
    })
    .join(' ');

const wrapText = (value, maxChars = 56) => {
  const text = sanitizeText(value);
  if (!text) return ['-'];

  const words = text.split(' ');
  const lines = [];
  let currentLine = '';

  words.forEach((word) => {
    const nextLine = currentLine ? `${currentLine} ${word}` : word;
    if (nextLine.length <= maxChars) {
      currentLine = nextLine;
      return;
    }

    if (currentLine) {
      lines.push(currentLine);
    }

    if (word.length <= maxChars) {
      currentLine = word;
      return;
    }

    for (let index = 0; index < word.length; index += maxChars) {
      lines.push(word.slice(index, index + maxChars));
    }
    currentLine = '';
  });

  if (currentLine) {
    lines.push(currentLine);
  }

  return lines.length ? lines : ['-'];
};

const formatCurrency = (amount, currency = 'INR') => {
  const numericAmount = Number(amount || 0);
  const safeAmount = Number.isFinite(numericAmount) ? numericAmount : 0;
  return `${sanitizeText(currency || 'INR')} ${safeAmount.toFixed(2)}`;
};

const formatDateTime = (value) => {
  if (!value) return '-';
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return sanitizeText(value) || '-';
  }

  return parsed.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

const normalizeEvents = (events) => {
  if (!Array.isArray(events)) return [];
  return Array.from(
    new Set(
      events
        .map((eventName) =>
          typeof eventName === 'string'
            ? eventName
            : eventName?.name || eventName?.title || eventName?.id || ''
        )
        .map((eventName) => sanitizeText(eventName))
        .filter(Boolean)
    )
  );
};

const normalizeAttendance = (attendance = {}) => ({
  day1: Boolean(attendance?.day1),
  day2: Boolean(attendance?.day2),
  day3: Boolean(attendance?.day3),
});

const canonicalBillStatus = (status) => {
  const normalized = sanitizeText(status).toLowerCase();
  if (normalized === 'paid' || normalized === 'captured') return 'Paid';
  if (normalized === 'failed') return 'Failed';
  return 'Pending';
};

const toFileSafe = (value) =>
  sanitizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'participant';

const defaultBillFileName = (bill) => {
  const billRef =
    bill?.payment?.paymentId ||
    bill?.payment?.transactionId ||
    bill?.payment?.orderId ||
    bill?.payment?.registrationId ||
    'bill';

  return `NEC-Pre-Conference-Payment-Bill-${toFileSafe(
    bill?.participant?.participantId || bill?.participant?.email || 'participant'
  )}-${toFileSafe(billRef)}.pdf`;
};

const reserveObject = (objects) => {
  objects.push(null);
  return objects.length;
};

const setObject = (objects, id, body) => {
  objects[id - 1] = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'binary');
};

const createStreamObject = (dictionaryBody, streamBuffer) =>
  Buffer.concat([
    Buffer.from(`<< ${dictionaryBody} /Length ${streamBuffer.length} >>\nstream\n`, 'binary'),
    streamBuffer,
    Buffer.from('\nendstream', 'binary'),
  ]);

const readUInt32 = (buffer, offset) => buffer.readUInt32BE(offset);

const paethPredictor = (left, up, upLeft) => {
  const p = left + up - upLeft;
  const pLeft = Math.abs(p - left);
  const pUp = Math.abs(p - up);
  const pUpLeft = Math.abs(p - upLeft);

  if (pLeft <= pUp && pLeft <= pUpLeft) return left;
  if (pUp <= pUpLeft) return up;
  return upLeft;
};

const decodePngToRgbImage = (buffer) => {
  const signature = buffer.slice(0, 8).toString('hex');
  if (signature !== '89504e470d0a1a0a') {
    throw new Error('Unsupported logo format. Expected PNG.');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset < buffer.length) {
    const chunkLength = readUInt32(buffer, offset);
    const chunkType = buffer.slice(offset + 4, offset + 8).toString('ascii');
    const chunkData = buffer.slice(offset + 8, offset + 8 + chunkLength);
    offset += chunkLength + 12;

    if (chunkType === 'IHDR') {
      width = readUInt32(chunkData, 0);
      height = readUInt32(chunkData, 4);
      bitDepth = chunkData[8];
      colorType = chunkData[9];

      if (bitDepth !== 8) {
        throw new Error('Unsupported logo PNG bit depth.');
      }

      if (![0, 2, 6].includes(colorType)) {
        throw new Error('Unsupported logo PNG color type.');
      }
    } else if (chunkType === 'IDAT') {
      idatChunks.push(chunkData);
    } else if (chunkType === 'IEND') {
      break;
    }
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const bytesPerPixel = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const scanlineLength = width * bytesPerPixel;
  const decoded = Buffer.alloc(width * height * bytesPerPixel);

  let readOffset = 0;
  let writeOffset = 0;
  let previousRow = Buffer.alloc(scanlineLength);

  for (let row = 0; row < height; row += 1) {
    const filterType = inflated[readOffset];
    readOffset += 1;

    const currentRow = Buffer.alloc(scanlineLength);

    for (let column = 0; column < scanlineLength; column += 1) {
      const rawByte = inflated[readOffset + column];
      const left = column >= bytesPerPixel ? currentRow[column - bytesPerPixel] : 0;
      const up = previousRow[column] || 0;
      const upLeft = column >= bytesPerPixel ? previousRow[column - bytesPerPixel] || 0 : 0;

      let value = rawByte;
      if (filterType === 1) value = (rawByte + left) & 255;
      if (filterType === 2) value = (rawByte + up) & 255;
      if (filterType === 3) value = (rawByte + Math.floor((left + up) / 2)) & 255;
      if (filterType === 4) value = (rawByte + paethPredictor(left, up, upLeft)) & 255;
      currentRow[column] = value;
    }

    currentRow.copy(decoded, writeOffset);
    writeOffset += currentRow.length;
    readOffset += currentRow.length;
    previousRow = currentRow;
  }

  const rgbRows = [];
  let pixelOffset = 0;

  for (let row = 0; row < height; row += 1) {
    const rgbRow = Buffer.alloc(width * 3);
    let rgbOffset = 0;

    for (let column = 0; column < width; column += 1) {
      if (colorType === 6) {
        const red = decoded[pixelOffset];
        const green = decoded[pixelOffset + 1];
        const blue = decoded[pixelOffset + 2];
        const alpha = decoded[pixelOffset + 3] / 255;

        rgbRow[rgbOffset] = Math.round(red * alpha + 255 * (1 - alpha));
        rgbRow[rgbOffset + 1] = Math.round(green * alpha + 255 * (1 - alpha));
        rgbRow[rgbOffset + 2] = Math.round(blue * alpha + 255 * (1 - alpha));
        pixelOffset += 4;
      } else if (colorType === 2) {
        rgbRow[rgbOffset] = decoded[pixelOffset];
        rgbRow[rgbOffset + 1] = decoded[pixelOffset + 1];
        rgbRow[rgbOffset + 2] = decoded[pixelOffset + 2];
        pixelOffset += 3;
      } else {
        const gray = decoded[pixelOffset];
        rgbRow[rgbOffset] = gray;
        rgbRow[rgbOffset + 1] = gray;
        rgbRow[rgbOffset + 2] = gray;
        pixelOffset += 1;
      }

      rgbOffset += 3;
    }

    rgbRows.push(Buffer.from([0]));
    rgbRows.push(rgbRow);
  }

  return {
    width,
    height,
    data: zlib.deflateSync(Buffer.concat(rgbRows)),
  };
};

const getCollegeLogoImage = () => {
  if (cachedLogoImage !== undefined) {
    return cachedLogoImage;
  }

  try {
    const buffer = fs.readFileSync(LOGO_SOURCE_PATH);
    cachedLogoBuffer = buffer;
    cachedLogoImage = decodePngToRgbImage(buffer);
  } catch (error) {
    console.warn('Payment bill logo load warning:', error?.message || error);
    cachedLogoBuffer = null;
    cachedLogoImage = null;
  }

  return cachedLogoImage;
};

const getCollegeLogoBuffer = () => {
  if (cachedLogoBuffer !== undefined) {
    return cachedLogoBuffer;
  }

  getCollegeLogoImage();
  return cachedLogoBuffer || null;
};

const drawRectTop = (ops, x, top, width, height, { fillColor, strokeColor, lineWidth } = {}) => {
  const y = PAGE_HEIGHT - top - height;
  ops.push('q');
  if (fillColor) {
    ops.push(`${toPdfColor(fillColor)} rg`);
  }
  if (strokeColor) {
    ops.push(`${toPdfColor(strokeColor)} RG`);
  }
  if (lineWidth) {
    ops.push(`${toPdfNumber(lineWidth)} w`);
  }
  ops.push(`${toPdfNumber(x)} ${toPdfNumber(y)} ${toPdfNumber(width)} ${toPdfNumber(height)} re`);

  if (fillColor && strokeColor) ops.push('B');
  else if (fillColor) ops.push('f');
  else ops.push('S');
  ops.push('Q');
};

const drawLineTop = (ops, x1, top1, x2, top2, { color = COLORS.line, lineWidth = 1 } = {}) => {
  const y1 = PAGE_HEIGHT - top1;
  const y2 = PAGE_HEIGHT - top2;
  ops.push('q');
  ops.push(`${toPdfColor(color)} RG`);
  ops.push(`${toPdfNumber(lineWidth)} w`);
  ops.push(`${toPdfNumber(x1)} ${toPdfNumber(y1)} m`);
  ops.push(`${toPdfNumber(x2)} ${toPdfNumber(y2)} l`);
  ops.push('S');
  ops.push('Q');
};

const drawTextTop = (
  ops,
  x,
  top,
  text,
  { size = 12, font = 'F1', color = COLORS.text } = {}
) => {
  const printableText = escapePdfText(text || ' ');
  const y = PAGE_HEIGHT - top - size;
  ops.push('BT');
  ops.push(`/${font} ${toPdfNumber(size)} Tf`);
  ops.push(`${toPdfColor(color)} rg`);
  ops.push(`1 0 0 1 ${toPdfNumber(x)} ${toPdfNumber(y)} Tm`);
  ops.push(`(${printableText || ' '}) Tj`);
  ops.push('ET');
};

const drawMultilineTextTop = (
  ops,
  x,
  top,
  lines,
  { size = 12, font = 'F1', color = COLORS.text, lineGap = 4 } = {}
) => {
  let currentTop = top;
  lines.forEach((line) => {
    drawTextTop(ops, x, currentTop, line, { size, font, color });
    currentTop += size + lineGap;
  });
  return currentTop;
};

const drawImageTop = (ops, imageName, x, top, width, height) => {
  const y = PAGE_HEIGHT - top - height;
  ops.push('q');
  ops.push(
    `${toPdfNumber(width)} 0 0 ${toPdfNumber(height)} ${toPdfNumber(x)} ${toPdfNumber(y)} cm`
  );
  ops.push(`/${imageName} Do`);
  ops.push('Q');
};

const fitSize = (originalWidth, originalHeight, maxWidth, maxHeight) => {
  if (!originalWidth || !originalHeight) {
    return { width: maxWidth, height: maxHeight };
  }

  const scale = Math.min(maxWidth / originalWidth, maxHeight / originalHeight);
  return {
    width: originalWidth * scale,
    height: originalHeight * scale,
  };
};

const drawQrMatrixTop = (ops, qrText, x, top, size) => {
  const qr = QRCode.create(qrText, { errorCorrectionLevel: 'M' });
  const moduleCount = qr.modules.size;
  const paddingModules = 4;
  const totalModules = moduleCount + paddingModules * 2;
  const moduleSize = size / totalModules;
  const startX = x + moduleSize * paddingModules;
  const startYTop = top + moduleSize * paddingModules;

  drawRectTop(ops, x, top, size, size, {
    fillColor: COLORS.white,
    strokeColor: COLORS.line,
    lineWidth: 1,
  });

  ops.push('q');
  ops.push(`${toPdfColor(COLORS.navy)} rg`);

  for (let row = 0; row < moduleCount; row += 1) {
    for (let column = 0; column < moduleCount; column += 1) {
      if (!qr.modules.get(row, column)) continue;

      const left = startX + column * moduleSize;
      const cellTop = startYTop + row * moduleSize;
      const y = PAGE_HEIGHT - cellTop - moduleSize;
      ops.push(
        `${toPdfNumber(left)} ${toPdfNumber(y)} ${toPdfNumber(moduleSize)} ${toPdfNumber(
          moduleSize
        )} re`
      );
    }
  }

  ops.push('f');
  ops.push('Q');
};

const drawSectionTitle = (ops, title, top) => {
  drawTextTop(ops, PAGE_PADDING, top, title, {
    size: 17,
    font: 'F2',
    color: COLORS.navy,
  });
  drawLineTop(ops, PAGE_PADDING, top + 28, PAGE_WIDTH - PAGE_PADDING, top + 28, {
    color: COLORS.line,
    lineWidth: 1,
  });
  return top + 44;
};

const drawDetailRows = (ops, rows, startTop, valueX, { valueMaxChars = 44 } = {}) => {
  let top = startTop;

  rows.forEach(([label, value]) => {
    const lines = wrapText(value || '-', valueMaxChars);
    drawTextTop(ops, PAGE_PADDING, top, `${label}:`, {
      size: 11.5,
      font: 'F2',
      color: COLORS.slate,
    });
    top = drawMultilineTextTop(ops, valueX, top, lines, {
      size: 11.5,
      font: 'F1',
      color: COLORS.text,
      lineGap: 4,
    });
    top += 8;
  });

  return top;
};

const drawHeader = (ops, bill, { compact = false } = {}) => {
  const height = compact ? 96 : 152;
  drawRectTop(ops, 0, 0, PAGE_WIDTH, height, { fillColor: COLORS.navy });

  const logoImage = getCollegeLogoImage();
  const logoBoxSize = compact ? 54 : 74;
  const logoLeft = PAGE_PADDING;
  const logoTop = compact ? 22 : 30;

  if (logoImage) {
    drawRectTop(ops, logoLeft - 8, logoTop - 6, logoBoxSize + 16, logoBoxSize + 12, {
      fillColor: COLORS.white,
    });
    const fitted = fitSize(logoImage.width, logoImage.height, logoBoxSize, logoBoxSize);
    drawImageTop(
      ops,
      'ImLogo',
      logoLeft + (logoBoxSize - fitted.width) / 2,
      logoTop + (logoBoxSize - fitted.height) / 2,
      fitted.width,
      fitted.height
    );
  }

  const textLeft = logoImage ? logoLeft + logoBoxSize + 28 : PAGE_PADDING;
  drawTextTop(ops, textLeft, compact ? 26 : 40, CONFERENCE_TITLE, {
    size: compact ? 24 : 28,
    font: 'F2',
    color: COLORS.white,
  });
  drawTextTop(ops, textLeft, compact ? 56 : 78, BILL_TITLE, {
    size: compact ? 15 : 18,
    font: 'F2',
    color: COLORS.white,
  });
  drawTextTop(
    ops,
    textLeft,
    compact ? 74 : 108,
    `Generated on ${formatDateTime(bill.generatedAt || new Date())}`,
    {
      size: 11.5,
      font: 'F1',
      color: [191, 219, 254],
    }
  );

  if (!compact) {
    drawTextTop(ops, PAGE_WIDTH - PAGE_PADDING - 116, 42, ORGANIZATION_NAME, {
      size: 10,
      font: 'F2',
      color: [191, 219, 254],
    });
  }

  return height + 28;
};

const createPageOne = (bill) => {
  const ops = [];
  let top = drawHeader(ops, bill, { compact: false });

  drawRectTop(ops, 34, top - 6, PAGE_WIDTH - 68, PAGE_HEIGHT - top - 24, {
    fillColor: COLORS.white,
    strokeColor: COLORS.line,
    lineWidth: 1,
  });

  top += 18;
  top = drawSectionTitle(ops, 'Participant Details', top);
  top = drawDetailRows(
    ops,
    [
      ['Participant Name', bill.participant.name],
      ['Participant ID', bill.participant.participantId],
      ['Role', bill.participant.role],
      ['Email', bill.participant.email],
      ['Phone', bill.participant.phone],
      ['Institution / Company', bill.participant.college],
      ['Department', bill.participant.department],
      ['Year', bill.participant.year],
    ],
    top,
    215,
    { valueMaxChars: 42 }
  );

  top += 12;
  top = drawSectionTitle(ops, 'Payment Details', top);
  top = drawDetailRows(
    ops,
    [
      ['Payment Status', bill.payment.status],
      ['Amount', formatCurrency(bill.payment.amount, bill.payment.currency)],
      ['Registration ID', bill.payment.registrationId],
      ['Order ID', bill.payment.orderId],
      ['Payment ID', bill.payment.paymentId],
      ['Transaction ID', bill.payment.transactionId],
      ['UPI ID', bill.payment.upiId],
      ['Payment Time', formatDateTime(bill.payment.paymentDate)],
    ],
    top,
    215,
    { valueMaxChars: 42 }
  );

  top += 18;
  drawRectTop(ops, PAGE_PADDING, top, PAGE_WIDTH - PAGE_PADDING * 2, 86, {
    fillColor: COLORS.cardAlt,
    strokeColor: COLORS.line,
    lineWidth: 1,
  });
  drawTextTop(ops, PAGE_PADDING + 16, top + 16, 'Bill Notes', {
    size: 14,
    font: 'F2',
    color: COLORS.navy,
  });
  drawMultilineTextTop(
    ops,
    PAGE_PADDING + 16,
    top + 40,
    [
      'This is an electronically generated NEC Pre Conference payment bill.',
      'Please retain this copy and the verification QR page for venue validation.',
    ],
    {
      size: 10.5,
      font: 'F1',
      color: COLORS.slate,
      lineGap: 5,
    }
  );

  return ops;
};

const createPageTwo = (bill, qrText) => {
  const ops = [];
  let top = drawHeader(ops, bill, { compact: true });

  drawSectionTitle(ops, 'Verification QR', top + 10);
  top += 58;

  const leftCardWidth = 220;
  drawRectTop(ops, PAGE_PADDING, top, leftCardWidth, 318, {
    fillColor: COLORS.card,
    strokeColor: COLORS.line,
    lineWidth: 1,
  });
  drawTextTop(ops, PAGE_PADDING + 18, top + 18, 'Scan At The Venue', {
    size: 15,
    font: 'F2',
    color: COLORS.navy,
  });
  drawMultilineTextTop(
    ops,
    PAGE_PADDING + 18,
    top + 44,
    [
      'The QR code contains participant, payment,',
      'and registered event details for validation.',
    ],
    {
      size: 10.5,
      font: 'F1',
      color: COLORS.slate,
      lineGap: 5,
    }
  );
  drawQrMatrixTop(ops, qrText, PAGE_PADDING + 20, top + 92, 176);
  drawTextTop(ops, PAGE_PADDING + 18, top + 284, `Participant: ${bill.participant.participantId}`, {
    size: 10.5,
    font: 'F2',
    color: COLORS.text,
  });
  drawTextTop(ops, PAGE_PADDING + 18, top + 304, `Payment: ${bill.payment.paymentId}`, {
    size: 10,
    font: 'F1',
    color: COLORS.slate,
  });

  const rightLeft = PAGE_PADDING + leftCardWidth + 22;
  const rightWidth = PAGE_WIDTH - rightLeft - PAGE_PADDING;

  drawRectTop(ops, rightLeft, top, rightWidth, 146, {
    fillColor: COLORS.white,
    strokeColor: COLORS.line,
    lineWidth: 1,
  });
  drawTextTop(ops, rightLeft + 16, top + 16, 'Quick Summary', {
    size: 15,
    font: 'F2',
    color: COLORS.navy,
  });

  const statusColor =
    bill.payment.status === 'Paid'
      ? COLORS.success
      : bill.payment.status === 'Failed'
        ? COLORS.danger
        : COLORS.warning;

  drawRectTop(ops, rightLeft + 16, top + 42, 92, 26, {
    fillColor: COLORS.accentSoft,
    strokeColor: COLORS.line,
    lineWidth: 1,
  });
  drawTextTop(ops, rightLeft + 28, top + 48, bill.payment.status, {
    size: 10.5,
    font: 'F2',
    color: statusColor,
  });
  drawTextTop(ops, rightLeft + 16, top + 86, 'Amount Paid', {
    size: 10.5,
    font: 'F2',
    color: COLORS.slate,
  });
  drawTextTop(ops, rightLeft + 16, top + 104, formatCurrency(bill.payment.amount, bill.payment.currency), {
    size: 18,
    font: 'F2',
    color: COLORS.navy,
  });
  drawTextTop(ops, rightLeft + 16, top + 128, `Order ID: ${bill.payment.orderId}`, {
    size: 9.75,
    font: 'F1',
    color: COLORS.muted,
  });

  const eventsTop = top + 164;
  drawRectTop(ops, rightLeft, eventsTop, rightWidth, 154, {
    fillColor: COLORS.card,
    strokeColor: COLORS.line,
    lineWidth: 1,
  });
  drawTextTop(ops, rightLeft + 16, eventsTop + 16, 'Registered Events', {
    size: 15,
    font: 'F2',
    color: COLORS.navy,
  });

  let eventTop = eventsTop + 42;
  const eventLines = [];
  bill.events.forEach((eventName, index) => {
    const wrapped = wrapText(`${index + 1}. ${eventName}`, 26);
    wrapped.forEach((line) => eventLines.push(line));
  });

  const maxEventLines = 10;
  const visibleEventLines =
    eventLines.length > maxEventLines
      ? [...eventLines.slice(0, maxEventLines - 1), `+ ${eventLines.length - maxEventLines + 1} more details`]
      : eventLines;

  if (visibleEventLines.length === 0) {
    visibleEventLines.push('No registered events found.');
  }

  visibleEventLines.forEach((line) => {
    drawTextTop(ops, rightLeft + 18, eventTop, line, {
      size: 10.75,
      font: 'F1',
      color: COLORS.text,
    });
    eventTop += 17;
  });

  const attendanceTop = top + 336;
  drawRectTop(ops, PAGE_PADDING, attendanceTop, PAGE_WIDTH - PAGE_PADDING * 2, 94, {
    fillColor: COLORS.white,
    strokeColor: COLORS.line,
    lineWidth: 1,
  });
  drawTextTop(ops, PAGE_PADDING + 16, attendanceTop + 16, 'Attendance Snapshot', {
    size: 14.5,
    font: 'F2',
    color: COLORS.navy,
  });
  drawTextTop(
    ops,
    PAGE_PADDING + 16,
    attendanceTop + 46,
    `Day 1: ${bill.attendance.day1 ? 'Present' : 'Not Marked'}`,
    {
      size: 11,
      font: 'F1',
      color: COLORS.text,
    }
  );
  drawTextTop(
    ops,
    PAGE_PADDING + 180,
    attendanceTop + 46,
    `Day 2: ${bill.attendance.day2 ? 'Present' : 'Not Marked'}`,
    {
      size: 11,
      font: 'F1',
      color: COLORS.text,
    }
  );
  drawTextTop(
    ops,
    PAGE_PADDING + 344,
    attendanceTop + 46,
    `Day 3: ${bill.attendance.day3 ? 'Present' : 'Not Marked'}`,
    {
      size: 11,
      font: 'F1',
      color: COLORS.text,
    }
  );
  drawMultilineTextTop(
    ops,
    PAGE_PADDING + 16,
    attendanceTop + 68,
    [
      'Carry this bill copy or the emailed PDF while attending the event.',
      'Admin verification can be completed using the QR code shown above.',
    ],
    {
      size: 10,
      font: 'F1',
      color: COLORS.slate,
      lineGap: 4,
    }
  );

  return ops;
};

const buildPdfBuffer = ({ pages, logoImage }) => {
  const objects = [];

  const catalogId = reserveObject(objects);
  const pagesId = reserveObject(objects);
  const fontRegularId = reserveObject(objects);
  const fontBoldId = reserveObject(objects);
  const logoImageId = logoImage ? reserveObject(objects) : null;
  const contentIds = pages.map(() => reserveObject(objects));
  const pageIds = pages.map(() => reserveObject(objects));

  setObject(
    objects,
    fontRegularId,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  );
  setObject(
    objects,
    fontBoldId,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'
  );

  if (logoImageId && logoImage) {
    setObject(
      objects,
      logoImageId,
      createStreamObject(
        `/Type /XObject /Subtype /Image /Width ${logoImage.width} /Height ${logoImage.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${logoImage.width} >>`,
        logoImage.data
      )
    );
  }

  pages.forEach((pageOps, index) => {
    const streamBuffer = Buffer.from(pageOps.join('\n'), 'binary');
    setObject(objects, contentIds[index], createStreamObject('', streamBuffer));

    const resources = `<< /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >>${
      logoImageId ? ` /XObject << /ImLogo ${logoImageId} 0 R >>` : ''
    } >>`;

    setObject(
      objects,
      pageIds[index],
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources ${resources} /Contents ${contentIds[index]} 0 R >>`
    );
  });

  setObject(
    objects,
    pagesId,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${
      pageIds.length
    } >>`
  );
  setObject(objects, catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  const headerBuffer = Buffer.from('%PDF-1.4\n', 'binary');
  let offset = headerBuffer.length;
  const bodyBuffers = [];
  const xrefEntries = ['0000000000 65535 f '];

  objects.forEach((body, index) => {
    const objectBuffer = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`, 'binary'),
      body,
      Buffer.from('\nendobj\n', 'binary'),
    ]);
    bodyBuffers.push(objectBuffer);
    xrefEntries.push(`${String(offset).padStart(10, '0')} 00000 n `);
    offset += objectBuffer.length;
  });

  const xrefOffset = offset;
  const trailerBuffer = Buffer.from(
    `xref\n0 ${objects.length + 1}\n${xrefEntries.join(
      '\n'
    )}\ntrailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`,
    'binary'
  );

  return Buffer.concat([headerBuffer, ...bodyBuffers, trailerBuffer]);
};

const buildBillModel = (rawBill) => ({
  generatedAt: rawBill?.generatedAt || new Date(),
  participant: {
    name: sanitizeText(rawBill?.participant?.name) || 'Participant',
    participantId: sanitizeText(rawBill?.participant?.participantId) || '-',
    email: sanitizeText(rawBill?.participant?.email) || '-',
    phone: sanitizeText(rawBill?.participant?.phone) || '-',
    role: sanitizeText(rawBill?.participant?.role) || 'Participant',
    department: sanitizeText(rawBill?.participant?.department) || 'Industry',
    year: sanitizeText(rawBill?.participant?.year) || '-',
    college: sanitizeText(rawBill?.participant?.college) || '-',
  },
  payment: {
    registrationId: sanitizeText(rawBill?.payment?.registrationId) || '-',
    status: canonicalBillStatus(rawBill?.payment?.status),
    amount: Number.isFinite(Number(rawBill?.payment?.amount))
      ? Number(rawBill.payment.amount)
      : 0,
    currency: sanitizeText(rawBill?.payment?.currency || 'INR') || 'INR',
    orderId: sanitizeText(rawBill?.payment?.orderId) || '-',
    paymentId: sanitizeText(rawBill?.payment?.paymentId) || '-',
    transactionId:
      sanitizeText(rawBill?.payment?.transactionId || rawBill?.payment?.paymentId) || '-',
    paymentDate: rawBill?.payment?.paymentDate || rawBill?.payment?.updatedAt || new Date(),
    upiId: sanitizeText(rawBill?.payment?.upiId) || '-',
  },
  events: normalizeEvents(rawBill?.events),
  attendance: normalizeAttendance(rawBill?.attendance),
});

const buildBillModelFromProfile = ({ profile, historyItem }) =>
  buildBillModel({
    generatedAt: new Date(),
    participant: {
      name: profile?.name,
      participantId: profile?.participantId,
      email: profile?.email,
      phone: profile?.phone,
      role: profile?.role,
      department: profile?.department,
      year: profile?.year,
      college: profile?.college,
    },
    payment: {
      registrationId: historyItem?.registrationId,
      status: historyItem?.status,
      amount: historyItem?.amount,
      currency: historyItem?.currency,
      orderId: historyItem?.orderId,
      paymentId: historyItem?.paymentId,
      transactionId: historyItem?.transactionId,
      paymentDate: historyItem?.paymentDate || historyItem?.updatedAt || historyItem?.createdAt,
      upiId: historyItem?.upiId,
    },
    events: Array.isArray(historyItem?.events) ? historyItem.events : profile?.registeredEvents,
    attendance: historyItem?.attendance || profile?.attendance,
  });

const buildBillModelFromPaymentData = ({ userData = {}, transactionId, amount, billData = {} }) =>
  buildBillModel({
    generatedAt: new Date(),
    participant: {
      name: billData?.name || userData?.name,
      participantId: billData?.participantId || userData?.participantId || userData?.userId,
      email: billData?.email || userData?.email,
      phone: billData?.phone || userData?.phone,
      role: billData?.role || userData?.role,
      department: billData?.department || userData?.department,
      year: billData?.year || userData?.year,
      college: billData?.college || userData?.college,
    },
    payment: {
      registrationId: billData?.registrationId,
      status: billData?.paymentStatus || 'Paid',
      amount,
      currency: billData?.currency || 'INR',
      orderId: billData?.orderId,
      paymentId: billData?.paymentId || transactionId,
      transactionId: billData?.transactionId || transactionId,
      paymentDate: billData?.paymentDate || new Date(),
      upiId: billData?.upiId,
    },
    events: billData?.events || userData?.events,
    attendance: billData?.attendance || userData?.attendance,
  });

const buildRegistrationQrPayload = (bill) => {
  const payload = {
    pid: bill?.participant?.participantId || '-',
    nm: bill?.participant?.name || 'Participant',
    em: bill?.participant?.email || '-',
    ph: bill?.participant?.phone || '-',
    dp: bill?.participant?.department || '-',
    yr: bill?.participant?.year || '-',
    clg: bill?.participant?.college || '-',
    amt: Number.isFinite(Number(bill?.payment?.amount)) ? Number(bill.payment.amount) : 0,
    tid: bill?.payment?.transactionId || '-',
    oid: bill?.payment?.orderId || '-',
    pyid: bill?.payment?.paymentId || bill?.payment?.transactionId || '-',
    upi: bill?.payment?.upiId || '-',
    cur: bill?.payment?.currency || 'INR',
  };

  const compactEvents = normalizeEvents(bill?.events).join('|');
  if (compactEvents && compactEvents.length <= 300) {
    payload.ev = compactEvents;
  }

  return payload;
};

const createPaymentBillArtifacts = async (billInput) => {
  const bill = buildBillModel(billInput);
  const qrPayload = buildRegistrationQrPayload(bill);
  const qrText = JSON.stringify(qrPayload);
  const qrPngBuffer = await QRCode.toBuffer(qrText, {
    errorCorrectionLevel: 'M',
    type: 'png',
    width: 240,
    margin: 1,
  });
  const logoImage = getCollegeLogoImage();
  const pdfBuffer = buildPdfBuffer({
    pages: [createPageOne(bill), createPageTwo(bill, qrText)],
    logoImage,
  });

  return {
    bill,
    qrPayload,
    qrText,
    qrPngBuffer,
    pdfBuffer,
    fileName: defaultBillFileName(bill),
  };
};

const createPaymentBillArtifactsFromProfile = async ({ profile, historyItem }) =>
  createPaymentBillArtifacts(buildBillModelFromProfile({ profile, historyItem }));

const createPaymentBillArtifactsFromPaymentData = async ({
  userData,
  transactionId,
  amount,
  billData,
}) =>
  createPaymentBillArtifacts(
    buildBillModelFromPaymentData({
      userData,
      transactionId,
      amount,
      billData,
    })
  );

const normalizeLookup = (value) => sanitizeText(value).toLowerCase();

const findMatchingHistoryItem = (history, criteria = {}) => {
  const items = Array.isArray(history) ? history : [];
  if (items.length === 0) return null;

  const exactMatches = [
    ['id', criteria.historyId],
    ['transactionId', criteria.transactionId],
    ['paymentId', criteria.paymentId],
    ['orderId', criteria.orderId],
    ['registrationId', criteria.registrationId],
  ];

  for (const [key, value] of exactMatches) {
    const normalized = normalizeLookup(value);
    if (!normalized) continue;
    const match = items.find((item) => normalizeLookup(item?.[key]) === normalized);
    if (match) return match;
  }

  const sequence = Number(criteria.sequence);
  if (Number.isFinite(sequence) && sequence > 0) {
    const bySequence = items.find((item) => Number(item?.sequence) === sequence);
    if (bySequence) return bySequence;
  }

  return null;
};

module.exports = {
  BILL_TITLE,
  CONFERENCE_TITLE,
  ORGANIZATION_NAME,
  buildRegistrationQrPayload,
  buildBillModelFromPaymentData,
  createPaymentBillArtifactsFromProfile,
  createPaymentBillArtifactsFromPaymentData,
  findMatchingHistoryItem,
  formatCurrency,
  formatDateTime,
  getCollegeLogoBuffer,
};
