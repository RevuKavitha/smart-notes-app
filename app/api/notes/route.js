import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/mongodb';
import Note from '@/models/Note';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const REQUIRED_COLUMNS = ['title', 'content'];

const parseCsvRows = (csvText) => {
  const rows = [];
  let row = [];
  let value = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        value += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      row.push(value.trim());
      value = '';
      continue;
    }

    if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i += 1;
      }
      row.push(value.trim());
      value = '';

      if (row.some((cell) => cell !== '')) {
        rows.push(row);
      }
      row = [];
      continue;
    }

    value += char;
  }

  if (value.length > 0 || row.length > 0) {
    row.push(value.trim());
    if (row.some((cell) => cell !== '')) {
      rows.push(row);
    }
  }

  return rows;
};

const parseTagString = (tagText = '') => {
  if (!tagText) return [];
  const separator = tagText.includes('|') ? '|' : tagText.includes(';') ? ';' : ',';
  return tagText
    .split(separator)
    .map((tag) => tag.trim())
    .filter(Boolean);
};

const parseBoolean = (value, defaultValue = false) => {
  if (value === undefined || value === null || value === '') return defaultValue;
  if (typeof value === 'boolean') return value;
  const normalized = String(value).trim().toLowerCase();
  return ['true', '1', 'yes', 'y'].includes(normalized);
};

const parseOptionalDate = (value) => {
  if (value === undefined || value === null || String(value).trim() === '') {
    return { isValid: true, value: null };
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return { isValid: false, value: null };
  }

  return { isValid: true, value: parsed };
};

const normalizeTitle = (title = '') => title.trim().toLowerCase();
const isValidObjectId = (value) => mongoose.Types.ObjectId.isValid(value);

const normalizeNote = (note) => ({
  ...note,
  favorite: note.favorite === true,
  isPinned: note.isPinned === true,
  isArchived: note.isArchived === true,
  isDeleted: note.isDeleted === true,
  reminderAt: note.reminderAt || null,
  deletedAt: note.deletedAt || null,
  updatedAt: note.updatedAt || note.createdAt,
});

const findColumnIndex = (headers, aliases) => {
  for (const alias of aliases) {
    const idx = headers.indexOf(alias);
    if (idx > -1) return idx;
  }
  return -1;
};

const buildUnstructuredTitle = (contentText, index) => {
  const trimmed = contentText.trim();
  const prefix = trimmed.slice(0, 40) || 'Imported note';
  return `${prefix} (${index + 1})`;
};

const buildListFilter = (searchParams) => {
  const search = searchParams.get('search');
  const view = searchParams.get('view');
  const showArchived = searchParams.get('showArchived') === 'true';
  const pinnedOnly = searchParams.get('pinnedOnly') === 'true';
  const dueOnly = searchParams.get('dueOnly') === 'true';

  const filter = {};

  if (view === 'trash') {
    filter.isDeleted = true;
  } else if (view === 'archived' || showArchived) {
    filter.isDeleted = { $ne: true };
    filter.isArchived = true;
  } else if (view === 'pinned' || pinnedOnly) {
    filter.isDeleted = { $ne: true };
    filter.isArchived = { $ne: true };
    filter.isPinned = true;
  } else {
    filter.isDeleted = { $ne: true };
    filter.isArchived = { $ne: true };
  }

  if (dueOnly) {
    filter.reminderAt = { $ne: null, $lte: new Date() };
  }

  if (search) {
    filter.$or = [
      { title: { $regex: search, $options: 'i' } },
      { content: { $regex: search, $options: 'i' } },
    ];
  }

  return filter;
};

export async function POST(request) {
  try {
    await connectDB();
    const body = await request.json();
    const { title, content, tags, bulkImport, csvData, reminderAt } = body;

    if (bulkImport === true) {
      if (!csvData || typeof csvData !== 'string') {
        return NextResponse.json(
          { error: 'CSV data is required for bulk import' },
          { status: 400 }
        );
      }

      const rows = parseCsvRows(csvData);
      if (rows.length < 2) {
        return NextResponse.json(
          { error: 'CSV must include a header row and at least one data row' },
          { status: 400 }
        );
      }

      const headers = rows[0].map((header) => header.toLowerCase().trim());
      const titleIndex = findColumnIndex(headers, ['title']);
      const contentIndex = findColumnIndex(headers, ['content']);
      const tagsIndex = findColumnIndex(headers, ['tags']);
      const favoriteIndex = findColumnIndex(headers, ['favorite']);
      const pinIndex = findColumnIndex(headers, ['ispinned', 'pinned']);
      const archivedIndex = findColumnIndex(headers, ['isarchived', 'archived']);
      const reminderIndex = findColumnIndex(headers, ['reminderat', 'reminder_at', 'reminder']);

      const hasStructuredColumns = titleIndex > -1 && contentIndex > -1;
      const dataRows = hasStructuredColumns ? rows.slice(1) : rows;
      const missingColumns = REQUIRED_COLUMNS.filter((column) => !headers.includes(column));

      const inputTitles = new Set();
      dataRows.forEach((row, rowIndex) => {
        if (hasStructuredColumns) {
          const rowTitle = (row[titleIndex] || '').trim();
          if (rowTitle) inputTitles.add(normalizeTitle(rowTitle));
          return;
        }

        const unstructuredContent = row.join(', ').trim();
        if (!unstructuredContent) return;
        const generatedTitle = buildUnstructuredTitle(unstructuredContent, rowIndex);
        inputTitles.add(normalizeTitle(generatedTitle));
      });

      const existing = await Note.find({
        titleLowercase: { $in: Array.from(inputTitles) },
        isDeleted: { $ne: true },
      }).select('titleLowercase').lean();
      const existingTitleSet = new Set(existing.map((note) => note.titleLowercase));

      const invalidRows = [];
      const seenInFile = new Set();
      const notesToInsert = [];

      dataRows.forEach((row, rowIndex) => {
        const rowNumber = hasStructuredColumns ? rowIndex + 2 : rowIndex + 1;
        const rowTitle = hasStructuredColumns
          ? (row[titleIndex] || '').trim()
          : buildUnstructuredTitle(row.join(', '), rowIndex);
        const rowContent = hasStructuredColumns
          ? (row[contentIndex] || '').trim()
          : row.join(', ').trim();

        if (!rowTitle || !rowContent) {
          invalidRows.push({
            row: rowNumber,
            reason: hasStructuredColumns ? 'Missing title/content' : 'Empty unstructured row',
          });
          return;
        }

        const normalizedTitle = normalizeTitle(rowTitle);
        if (existingTitleSet.has(normalizedTitle) || seenInFile.has(normalizedTitle)) {
          invalidRows.push({ row: rowNumber, reason: 'Duplicate title' });
          return;
        }

        const parsedReminder = parseOptionalDate(
          reminderIndex > -1 ? row[reminderIndex] || '' : null
        );
        if (!parsedReminder.isValid) {
          invalidRows.push({ row: rowNumber, reason: 'Invalid reminder date' });
          return;
        }

        seenInFile.add(normalizedTitle);
        notesToInsert.push({
          title: rowTitle,
          content: rowContent,
          titleLowercase: normalizedTitle,
          tags: hasStructuredColumns && tagsIndex > -1 ? parseTagString(row[tagsIndex] || '') : [],
          favorite:
            hasStructuredColumns && favoriteIndex > -1
              ? parseBoolean(row[favoriteIndex], false)
              : false,
          isPinned: hasStructuredColumns && pinIndex > -1 ? parseBoolean(row[pinIndex], false) : false,
          isArchived:
            hasStructuredColumns && archivedIndex > -1
              ? parseBoolean(row[archivedIndex], false)
              : false,
          reminderAt: parsedReminder.value,
        });
      });

      if (notesToInsert.length === 0) {
        return NextResponse.json(
          { error: 'No valid rows found in CSV for import', skippedRows: invalidRows },
          { status: 400 }
        );
      }

      const insertedNotes = await Note.insertMany(notesToInsert, { ordered: false });
      const insertedIds = insertedNotes.map((note) => note._id);
      const persistedNotes = await Note.find({ _id: { $in: insertedIds } }).lean();

      if (persistedNotes.length !== insertedIds.length) {
        return NextResponse.json(
          {
            error: 'Import partially persisted. Please retry.',
            insertedCount: persistedNotes.length,
            expectedCount: insertedIds.length,
          },
          { status: 500 }
        );
      }

      return NextResponse.json(
        {
          message: hasStructuredColumns
            ? 'CSV imported successfully'
            : 'Unstructured CSV imported successfully',
          mode: hasStructuredColumns ? 'structured' : 'unstructured',
          insertedCount: persistedNotes.length,
          skippedCount: invalidRows.length,
          skippedRows: invalidRows,
          notes: persistedNotes.map((note) => normalizeNote(note)),
          warning:
            missingColumns.length > 0
              ? `Missing structured columns (${missingColumns.join(', ')}). Imported in unstructured mode.`
              : null,
        },
        { status: 201 }
      );
    }

    const cleanTitle = title?.trim();
    const cleanContent = content?.trim();
    if (!cleanTitle || !cleanContent) {
      return NextResponse.json(
        { error: 'Title and content are required' },
        { status: 400 }
      );
    }

    const normalizedTitle = normalizeTitle(cleanTitle);
    const duplicate = await Note.findOne({
      titleLowercase: normalizedTitle,
      isDeleted: { $ne: true },
    }).lean();
    if (duplicate) {
      return NextResponse.json(
        { error: 'A note with the same title already exists' },
        { status: 409 }
      );
    }

    const parsedReminder = parseOptionalDate(reminderAt);
    if (!parsedReminder.isValid) {
      return NextResponse.json(
        { error: 'Invalid reminder date format' },
        { status: 400 }
      );
    }

    const note = await Note.create({
      title: cleanTitle,
      content: cleanContent,
      titleLowercase: normalizedTitle,
      tags: tags || [],
      reminderAt: parsedReminder.value,
    });

    return NextResponse.json(normalizeNote(note.toObject()), { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to create note', details: error.message },
      { status: 500 }
    );
  }
}

export async function GET(request) {
  try {
    await connectDB();
    const { searchParams } = new URL(request.url);
    const view = searchParams.get('view');

    const filter = buildListFilter(searchParams);
    const sort =
      view === 'trash'
        ? { deletedAt: -1, updatedAt: -1 }
        : { isPinned: -1, createdAt: -1 };

    const notes = await Note.find(filter).sort(sort).lean();
    return NextResponse.json(notes.map(normalizeNote), {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to fetch notes', details: error.message },
      { status: 500 }
    );
  }
}

export async function PUT(request) {
  try {
    await connectDB();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const body = await request.json();
    const { title, content, tags, favorite, isPinned, isArchived, reminderAt } = body;

    if (!id) {
      return NextResponse.json(
        { error: 'Note ID is required' },
        { status: 400 }
      );
    }
    if (!isValidObjectId(id)) {
      return NextResponse.json(
        { error: 'Invalid note ID' },
        { status: 400 }
      );
    }

    const cleanTitle = title?.trim();
    const cleanContent = content?.trim();
    if (!cleanTitle || !cleanContent) {
      return NextResponse.json(
        { error: 'Title and content are required' },
        { status: 400 }
      );
    }

    const normalizedTitle = normalizeTitle(cleanTitle);
    const duplicate = await Note.findOne({
      _id: { $ne: id },
      titleLowercase: normalizedTitle,
      isDeleted: { $ne: true },
    }).lean();
    if (duplicate) {
      return NextResponse.json(
        { error: 'A note with the same title already exists' },
        { status: 409 }
      );
    }

    const updateData = {
      title: cleanTitle,
      content: cleanContent,
      titleLowercase: normalizedTitle,
      tags: tags || [],
    };

    if (favorite !== undefined) updateData.favorite = parseBoolean(favorite);
    if (isPinned !== undefined) updateData.isPinned = parseBoolean(isPinned);
    if (isArchived !== undefined) updateData.isArchived = parseBoolean(isArchived);
    if (reminderAt !== undefined) {
      const parsedReminder = parseOptionalDate(reminderAt);
      if (!parsedReminder.isValid) {
        return NextResponse.json(
          { error: 'Invalid reminder date format' },
          { status: 400 }
        );
      }
      updateData.reminderAt = parsedReminder.value;
    }

    const note = await Note.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true }
    ).lean();

    if (!note) {
      return NextResponse.json(
        { error: 'Note not found' },
        { status: 404 }
      );
    }

    return NextResponse.json(normalizeNote(note));
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to update note', details: error.message },
      { status: 500 }
    );
  }
}

export async function PATCH(request) {
  try {
    await connectDB();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const action = searchParams.get('action') || 'favorite';
    const body = await request.json();

    if (!id) {
      return NextResponse.json(
        { error: 'Note ID is required' },
        { status: 400 }
      );
    }
    if (!isValidObjectId(id)) {
      return NextResponse.json(
        { error: 'Invalid note ID' },
        { status: 400 }
      );
    }

    const existing = await Note.findById(id).lean();
    if (!existing) {
      return NextResponse.json(
        { error: 'Note not found' },
        { status: 404 }
      );
    }

    const updateData = {};

    switch (action) {
      case 'pin':
        updateData.isPinned = body.value !== undefined ? parseBoolean(body.value) : !existing.isPinned;
        break;
      case 'archive':
        updateData.isArchived = true;
        break;
      case 'unarchive':
        updateData.isArchived = false;
        break;
      case 'restore':
        updateData.isDeleted = false;
        updateData.deletedAt = null;
        break;
      case 'setReminder': {
        const parsedReminder = parseOptionalDate(body.reminderAt);
        if (!parsedReminder.isValid) {
          return NextResponse.json(
            { error: 'Invalid reminder date format' },
            { status: 400 }
          );
        }
        updateData.reminderAt = parsedReminder.value;
        break;
      }
      case 'clearReminder':
        updateData.reminderAt = null;
        break;
      case 'favorite':
      default:
        updateData.favorite =
          body.favorite !== undefined ? parseBoolean(body.favorite) : !existing.favorite;
        break;
    }

    const note = await Note.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true }
    ).lean();

    return NextResponse.json(normalizeNote(note));
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to update note', details: error.message },
      { status: 500 }
    );
  }
}

export async function DELETE(request) {
  try {
    await connectDB();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const force = searchParams.get('force') === 'true';

    if (!id) {
      return NextResponse.json(
        { error: 'Note ID is required' },
        { status: 400 }
      );
    }
    if (!isValidObjectId(id)) {
      return NextResponse.json(
        { error: 'Invalid note ID' },
        { status: 400 }
      );
    }

    if (force) {
      const deleted = await Note.findByIdAndDelete(id).lean();
      if (!deleted) {
        return NextResponse.json(
          { error: 'Note not found' },
          { status: 404 }
        );
      }
      return NextResponse.json({ message: 'Note permanently deleted' });
    }

    const note = await Note.findByIdAndUpdate(
      id,
      { $set: { isDeleted: true, deletedAt: new Date(), isArchived: false } },
      { new: true }
    ).lean();

    if (!note) {
      return NextResponse.json(
        { error: 'Note not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({ message: 'Note moved to trash' });
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to delete note', details: error.message },
      { status: 500 }
    );
  }
}
