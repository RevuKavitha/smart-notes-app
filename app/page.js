'use client';

import { useState, useEffect, useRef } from 'react';
import Toast from '@/components/Toast';

export default function Home() {
  const [notes, setNotes] = useState([]);
  const [allNotes, setAllNotes] = useState([]); // Store all notes for filtering
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');
  const [reminderAt, setReminderAt] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [sortBy, setSortBy] = useState('newest'); // newest, oldest, alphabetical, favorites
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [showPinned, setShowPinned] = useState(false);
  const [showDueOnly, setShowDueOnly] = useState(false);
  const [theme, setTheme] = useState('dark'); // dark, light
  const [loading, setLoading] = useState(false);
  const [deletingNoteId, setDeletingNoteId] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [noteToDelete, setNoteToDelete] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingNote, setEditingNote] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editReminderAt, setEditReminderAt] = useState('');
  const [updatingNoteId, setUpdatingNoteId] = useState(null);
  const [importingCsv, setImportingCsv] = useState(false);
  const [dueReminders, setDueReminders] = useState([]);
  const [toast, setToast] = useState(null);
  const csvInputRef = useRef(null);
  const alertedReminderKeysRef = useRef(new Set());
  const audioContextRef = useRef(null);

  // Fetch notes when search/filter modes change
  useEffect(() => {
    fetchNotes();
  }, [searchQuery, showArchived, showTrash, showPinned, showDueOnly]);

  // Load theme from localStorage on mount
  useEffect(() => {
    const savedTheme = localStorage.getItem('theme') || 'dark';
    setTheme(savedTheme);
    document.documentElement.classList.toggle('light', savedTheme === 'light');
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      pollDueReminders();
    }, 30000);

    return () => clearInterval(timer);
  }, []);

  // Filter and sort notes
  useEffect(() => {
    let filtered = [...allNotes];

    // Filter by tag
    if (selectedTag) {
      filtered = filtered.filter((note) =>
        note.tags && note.tags.some((tag) => tag.toLowerCase() === selectedTag.toLowerCase())
      );
    }

    // Filter by favorites
    if (showFavoritesOnly) {
      filtered = filtered.filter((note) => note.favorite === true);
    }

    const getCreatedTime = (note) => {
      const time = new Date(note.createdAt || note.updatedAt || 0).getTime();
      return Number.isNaN(time) ? 0 : time;
    };

    const getUpdatedTime = (note) => {
      const time = new Date(note.updatedAt || note.createdAt || 0).getTime();
      return Number.isNaN(time) ? 0 : time;
    };

    // Sort notes
    filtered.sort((a, b) => {
      switch (sortBy) {
        case 'oldest':
          return getCreatedTime(a) - getCreatedTime(b) || a.title.localeCompare(b.title);
        case 'alphabetical':
          return a.title.localeCompare(b.title) || getCreatedTime(b) - getCreatedTime(a);
        case 'favorites':
          return Number(b.favorite === true) - Number(a.favorite === true) || getUpdatedTime(b) - getUpdatedTime(a);
        case 'newest':
        default:
          return getCreatedTime(b) - getCreatedTime(a) || a.title.localeCompare(b.title);
      }
    });

    setNotes(filtered);
  }, [selectedTag, allNotes, sortBy, showFavoritesOnly]);

  const playReminderSound = () => {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;

      if (!audioContextRef.current) {
        audioContextRef.current = new AudioContextClass();
      }
      const context = audioContextRef.current;
      const now = context.currentTime;

      const oscillator = context.createOscillator();
      const gainNode = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(880, now);
      oscillator.frequency.setValueAtTime(660, now + 0.15);
      gainNode.gain.setValueAtTime(0.0001, now);
      gainNode.gain.exponentialRampToValueAtTime(0.15, now + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
      oscillator.connect(gainNode);
      gainNode.connect(context.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.36);
    } catch (error) {
      console.error('Reminder sound blocked:', error);
    }
  };

  const triggerReminderAlerts = (dueNotes) => {
    dueNotes.forEach((note) => {
      const reminderKey = `${note._id}-${note.reminderAt}`;
      if (alertedReminderKeysRef.current.has(reminderKey)) return;

      alertedReminderKeysRef.current.add(reminderKey);
      setToast({ message: `Reminder: ${note.title}`, type: 'info' });
      playReminderSound();

      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Smart Notes Reminder', {
          body: note.title,
        });
      }
    });
  };

  const pollDueReminders = async () => {
    try {
      const dueResponse = await fetch('/api/notes?dueOnly=true', { cache: 'no-store' });
      const dueData = await dueResponse.json();
      if (dueResponse.ok && Array.isArray(dueData)) {
        setDueReminders(dueData);
        triggerReminderAlerts(dueData);
      } else {
        setDueReminders([]);
      }
    } catch (error) {
      console.error('Error checking reminders:', error);
      setDueReminders([]);
    }
  };

  const fetchNotes = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (searchQuery) params.set('search', searchQuery);
      if (showArchived) params.set('showArchived', 'true');
      if (showTrash) params.set('view', 'trash');
      if (showPinned) params.set('pinnedOnly', 'true');
      if (showDueOnly) params.set('dueOnly', 'true');
      const query = params.toString();
      const url = query ? `/api/notes?${query}` : '/api/notes';
      const response = await fetch(url, { cache: 'no-store' });
      const data = await response.json();
      
      // Ensure data is always an array
      if (response.ok && Array.isArray(data)) {
        const notesWithFavorites = data.map((note) => ({
          ...note,
          favorite: note.favorite === true,
          isPinned: note.isPinned === true,
          isArchived: note.isArchived === true,
          isDeleted: note.isDeleted === true,
          reminderAt: note.reminderAt || null,
          updatedAt: note.updatedAt || note.createdAt,
        }));
        setAllNotes(notesWithFavorites);

        if (!showTrash) {
          await pollDueReminders();
        } else {
          setDueReminders([]);
        }
      } else {
        // If error response, set empty array and log error
        console.error('Error fetching notes:', data.error || 'Unknown error');
        setNotes([]);
        setAllNotes([]);
        setDueReminders([]);
      }
    } catch (error) {
      console.error('Error fetching notes:', error);
      setNotes([]);
      setDueReminders([]);
    } finally {
      setLoading(false);
    }
  };

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
  };

  const handleCreateNote = async (e) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      showToast('Title and content are required', 'error');
      return;
    }

    try {
      const tagsArray = tags
        ? tags.split(',').map((tag) => tag.trim()).filter((tag) => tag)
        : [];

      const response = await fetch('/api/notes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          tags: tagsArray,
          reminderAt: reminderAt || null,
        }),
      });

      if (response.ok) {
        const newNote = await response.json();
        // Ensure favorite is boolean
        const noteWithFavorite = {
          ...newNote,
          favorite: newNote.favorite === true
        };
        setAllNotes([noteWithFavorite, ...allNotes]);
        setTitle('');
        setContent('');
        setTags('');
        setReminderAt('');
        showToast('Note created successfully!', 'success');
        if ('Notification' in window && Notification.permission === 'default') {
          Notification.requestPermission().catch(() => {});
        }
        fetchNotes();
      } else {
        const error = await response.json();
        showToast(error.error || 'Failed to create note', 'error');
      }
    } catch (error) {
      console.error('Error creating note:', error);
      showToast('Failed to create note', 'error');
    }
  };

  const handleCsvImport = async (e) => {
    e.preventDefault();
    const file = csvInputRef.current?.files?.[0];

    if (!file) {
      showToast('Please select a CSV file', 'error');
      return;
    }

    if (!file.name.toLowerCase().endsWith('.csv')) {
      showToast('Please upload a valid .csv file', 'error');
      return;
    }

    try {
      setImportingCsv(true);
      const csvData = await file.text();
      const response = await fetch('/api/notes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          bulkImport: true,
          csvData,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        showToast(result.error || 'Failed to import CSV', 'error');
        return;
      }

      await fetchNotes();
      if (csvInputRef.current) {
        csvInputRef.current.value = '';
      }

      const skipMessage =
        result.skippedCount > 0 ? ` (${result.skippedCount} row(s) skipped)` : '';
      showToast(`Imported ${result.insertedCount} note(s)${skipMessage}`, 'success');
    } catch (error) {
      console.error('Error importing CSV:', error);
      showToast('Failed to import CSV', 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleDeleteClick = (id, title) => {
    setNoteToDelete({ id, title });
    setShowDeleteModal(true);
  };

  const handleDeleteConfirm = async () => {
    if (!noteToDelete) return;

    try {
      setDeletingNoteId(noteToDelete.id);
      const response = await fetch(`/api/notes?id=${noteToDelete.id}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setAllNotes(allNotes.filter((note) => note._id !== noteToDelete.id));
        setShowDeleteModal(false);
        setNoteToDelete(null);
        showToast('Note moved to trash', 'success');
        fetchNotes();
      } else {
        const error = await response.json();
        showToast(error.details ? `${error.error}: ${error.details}` : (error.error || 'Failed to delete note'), 'error');
      }
    } catch (error) {
      console.error('Error deleting note:', error);
      showToast('Failed to delete note', 'error');
    } finally {
      setDeletingNoteId(null);
    }
  };

  const handleDeleteCancel = () => {
    setShowDeleteModal(false);
    setNoteToDelete(null);
  };

  const handleEditClick = (note) => {
    const reminderValue = note.reminderAt
      ? new Date(note.reminderAt).toISOString().slice(0, 16)
      : '';
    setEditingNote(note);
    setEditTitle(note.title);
    setEditContent(note.content);
    setEditTags(note.tags ? note.tags.join(', ') : '');
    setEditReminderAt(reminderValue);
    setShowEditModal(true);
  };

  const handleEditCancel = () => {
    setShowEditModal(false);
    setEditingNote(null);
    setEditTitle('');
    setEditContent('');
    setEditTags('');
    setEditReminderAt('');
  };

  const updateNoteState = (updatedNote) => {
    setAllNotes((prevNotes) =>
      prevNotes.map((note) => (note._id === updatedNote._id ? updatedNote : note))
    );
  };

  const handleToggleFavorite = async (noteId, currentFavorite) => {
    try {
      const newFavoriteStatus = !currentFavorite;
      const response = await fetch(`/api/notes?id=${noteId}&action=favorite`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ favorite: newFavoriteStatus }),
      });

      if (response.ok) {
        const updatedNote = await response.json();
        // Ensure favorite is boolean
        const noteWithFavorite = {
          ...updatedNote,
          favorite: updatedNote.favorite === true
        };
        const updatedAllNotes = allNotes.map((note) =>
          note._id === noteId ? noteWithFavorite : note
        );
        updateNoteState(noteWithFavorite);
        
        // If favoriting a note, automatically show favorites filter
        if (noteWithFavorite.favorite === true && !showFavoritesOnly) {
          setShowFavoritesOnly(true);
          // Clear tag filter so the newly favorited note shows up
          if (selectedTag) {
            setSelectedTag('');
          }
          showToast('Note added to favorites! Showing favorites list.', 'success');
        } else if (noteWithFavorite.favorite === false && showFavoritesOnly) {
          // If unfavoriting and we're viewing favorites, check if there are any favorites left
          const remainingFavorites = updatedAllNotes.filter((note) => note.favorite === true);
          if (remainingFavorites.length === 0) {
            setShowFavoritesOnly(false);
            showToast('Note removed from favorites. Showing all notes.', 'info');
          } else {
            showToast('Note removed from favorites', 'success');
          }
        } else {
          showToast(
            noteWithFavorite.favorite === true ? 'Note added to favorites!' : 'Note removed from favorites',
            'success'
          );
        }
      } else {
        const errorData = await response.json();
        console.error('Failed to update favorite:', errorData);
        showToast('Failed to update favorite status', 'error');
      }
    } catch (error) {
      console.error('Error toggling favorite:', error);
      showToast('Failed to update favorite status', 'error');
    }
  };

  const handleTogglePin = async (noteId, currentPinned) => {
    try {
      const response = await fetch(`/api/notes?id=${noteId}&action=pin`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: !currentPinned }),
      });

      const data = await response.json();
      if (!response.ok) {
        showToast(data.details ? `${data.error}: ${data.details}` : (data.error || 'Failed to update pin status'), 'error');
        return;
      }

      updateNoteState(data);
      showToast(data.isPinned ? 'Note pinned' : 'Note unpinned', 'success');
    } catch (error) {
      console.error('Error toggling pin:', error);
      showToast('Failed to update pin status', 'error');
    }
  };

  const handleToggleArchive = async (noteId, isArchived) => {
    try {
      const action = isArchived ? 'unarchive' : 'archive';
      const response = await fetch(`/api/notes?id=${noteId}&action=${action}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await response.json();
      if (!response.ok) {
        showToast(data.details ? `${data.error}: ${data.details}` : (data.error || 'Failed to update archive status'), 'error');
        return;
      }
      showToast(data.isArchived ? 'Note archived' : 'Note unarchived', 'success');
      fetchNotes();
    } catch (error) {
      console.error('Error toggling archive:', error);
      showToast('Failed to update archive status', 'error');
    }
  };

  const handleRestoreNote = async (noteId) => {
    try {
      const response = await fetch(`/api/notes?id=${noteId}&action=restore`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await response.json();
      if (!response.ok) {
        showToast(data.details ? `${data.error}: ${data.details}` : (data.error || 'Failed to restore note'), 'error');
        return;
      }
      showToast('Note restored from trash', 'success');
      fetchNotes();
    } catch (error) {
      console.error('Error restoring note:', error);
      showToast('Failed to restore note', 'error');
    }
  };

  const handlePermanentDelete = async (noteId) => {
    try {
      setDeletingNoteId(noteId);
      const response = await fetch(`/api/notes?id=${noteId}&force=true`, {
        method: 'DELETE',
      });
      const data = await response.json();
      if (!response.ok) {
        showToast(data.details ? `${data.error}: ${data.details}` : (data.error || 'Failed to delete permanently'), 'error');
        return;
      }
      showToast('Note permanently deleted', 'success');
      fetchNotes();
    } catch (error) {
      console.error('Error deleting note permanently:', error);
      showToast('Failed to delete permanently', 'error');
    } finally {
      setDeletingNoteId(null);
    }
  };

  const handleUpdateNote = async (e) => {
    e.preventDefault();
    if (!editTitle.trim() || !editContent.trim()) {
      showToast('Title and content are required', 'error');
      return;
    }

    if (!editingNote) return;

    try {
      setUpdatingNoteId(editingNote._id);
      const tagsArray = editTags
        ? editTags.split(',').map((tag) => tag.trim()).filter((tag) => tag)
        : [];

      const response = await fetch(`/api/notes?id=${editingNote._id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: editTitle.trim(),
          content: editContent.trim(),
          tags: tagsArray,
          reminderAt: editReminderAt || null,
          favorite: editingNote.favorite === true,
          isPinned: editingNote.isPinned === true,
          isArchived: editingNote.isArchived === true,
        }),
      });

      if (response.ok) {
        const updatedNote = await response.json();
        // Ensure favorite is boolean
        const noteWithFavorite = {
          ...updatedNote,
          favorite: updatedNote.favorite === true
        };
        setAllNotes(allNotes.map((note) =>
          note._id === editingNote._id ? noteWithFavorite : note
        ));
        setShowEditModal(false);
        setEditingNote(null);
        setEditTitle('');
        setEditContent('');
        setEditTags('');
        setEditReminderAt('');
        showToast('Note updated successfully!', 'success');
        fetchNotes();
      } else {
        const error = await response.json();
        showToast(error.error || 'Failed to update note', 'error');
      }
    } catch (error) {
      console.error('Error updating note:', error);
      showToast('Failed to update note', 'error');
    } finally {
      setUpdatingNoteId(null);
    }
  };

  // Get all unique tags from notes
  const getAllTags = () => {
    const tagSet = new Set();
    allNotes.forEach((note) => {
      if (note.tags && Array.isArray(note.tags)) {
        note.tags.forEach((tag) => tagSet.add(tag));
      }
    });
    return Array.from(tagSet).sort();
  };

  const toggleTheme = () => {
    const newTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(newTheme);
    localStorage.setItem('theme', newTheme);
    document.documentElement.classList.toggle('light', newTheme === 'light');
  };

  const getWordCount = (text) => {
    if (!text) return { words: 0, characters: 0 };
    const words = text.trim().split(/\s+/).filter((w) => w.length > 0);
    return {
      words: words.length,
      characters: text.length,
    };
  };

  const exportNotes = (format = 'json') => {
    const notesToExport = showFavoritesOnly
      ? allNotes.filter((note) => note.favorite)
      : allNotes;

    if (format === 'json') {
      const dataStr = JSON.stringify(notesToExport, null, 2);
      const dataBlob = new Blob([dataStr], { type: 'application/json' });
      const url = URL.createObjectURL(dataBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `notes-${new Date().toISOString().split('T')[0]}.json`;
      link.click();
      showToast('Notes exported as JSON!', 'success');
    } else if (format === 'markdown') {
      let markdown = '# My Study Notes\n\n';
      notesToExport.forEach((note) => {
        markdown += `## ${note.title}\n\n`;
        markdown += `${note.content}\n\n`;
        if (note.tags && note.tags.length > 0) {
          markdown += `Tags: ${note.tags.join(', ')}\n\n`;
        }
        markdown += `Created: ${new Date(note.createdAt).toLocaleDateString()}\n\n`;
        markdown += '---\n\n';
      });
      const dataBlob = new Blob([markdown], { type: 'text/markdown' });
      const url = URL.createObjectURL(dataBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `notes-${new Date().toISOString().split('T')[0]}.md`;
      link.click();
      showToast('Notes exported as Markdown!', 'success');
    }
  };

  // Format timestamp to show relative time
  const formatTimestamp = (dateString) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInSeconds = Math.floor((now - date) / 1000);
    const diffInMinutes = Math.floor(diffInSeconds / 60);
    const diffInHours = Math.floor(diffInMinutes / 60);
    const diffInDays = Math.floor(diffInHours / 24);

    if (diffInSeconds < 60) {
      return 'Just now';
    } else if (diffInMinutes < 60) {
      return `${diffInMinutes} minute${diffInMinutes > 1 ? 's' : ''} ago`;
    } else if (diffInHours < 24) {
      return `${diffInHours} hour${diffInHours > 1 ? 's' : ''} ago`;
    } else if (diffInDays < 7) {
      return `${diffInDays} day${diffInDays > 1 ? 's' : ''} ago`;
    } else {
      return date.toLocaleDateString(undefined, {
        day: '2-digit',
        month: 'short',
        year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
      });
    }
  };

  return (
    <div className={`page-enter min-h-screen ${theme === 'dark' ? 'bg-slate-950 text-slate-50' : 'bg-slate-100 text-gray-900'}`}>
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-4 py-8 sm:px-6 lg:px-10">
        {/* Top bar */}
        <header className={`section-enter mb-8 flex flex-col gap-4 border-b ${theme === 'dark' ? 'border-white/10' : 'border-gray-300'} pb-6 sm:flex-row sm:items-center sm:justify-between`}>
          <div>
            <div className="flex items-center gap-3">
              {/* Large Impressive Hourglass GIF */}
              <div className="relative h-20 w-20 flex-shrink-0">
                <img
                  src="/images/sandclock.gif"
                  alt="Hourglass"
                  className={`relative h-full w-full rounded-full object-cover ${theme === 'dark' ? 'ring-1 ring-white/15' : 'ring-1 ring-gray-300'}`}
                  style={{ imageRendering: 'auto' }}
                />
              </div>
              <div>
                <p className={`text-xs font-semibold uppercase tracking-[0.2em] ${theme === 'dark' ? 'text-indigo-400' : 'text-indigo-600'}`}>
                  Study Workspace
                </p>
                <h1 className={`mt-2 text-3xl font-semibold tracking-tight sm:text-4xl ${theme === 'dark' ? 'text-slate-50' : 'text-gray-900'}`}>
                  Smart Study Notes Manager
                </h1>
              </div>
            </div>
            <p className={`mt-2 max-w-xl text-sm ${theme === 'dark' ? 'text-slate-400' : 'text-gray-600'}`}>
              Capture key concepts, organise with tags, and instantly search across your premium notes dashboard.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              className={`rounded-xl border px-4 py-2 text-sm font-medium transition ${
                theme === 'dark'
                  ? 'border-white/10 bg-slate-800 text-slate-300 hover:bg-slate-700'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>

            {/* Search Bar */}
            <div className="w-full max-w-md">
              <div className="relative">
                <span className={`pointer-events-none absolute inset-y-0 left-3 flex items-center ${theme === 'dark' ? 'text-slate-400' : 'text-gray-400'}`}>
                  Search
                </span>
                <input
                  type="text"
                  placeholder="Search notes (title & content)..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    // Clear tag filter when searching
                    if (e.target.value && selectedTag) {
                      setSelectedTag('');
                    }
                  }}
                  className={`w-full rounded-xl border py-2.5 pl-16 pr-3 text-sm shadow-sm outline-none transition focus:ring-2 ${
                    theme === 'dark'
                      ? 'border-white/10 bg-white/5 text-slate-100 focus:border-indigo-400 focus:bg-slate-900/60 focus:ring-indigo-500/60'
                      : 'border-gray-300 bg-white text-gray-900 focus:border-indigo-500 focus:ring-indigo-500/60'
                  }`}
                />
              </div>
            </div>
          </div>
        </header>

        {/* Controls Bar */}
        <div className={`section-enter mb-6 rounded-2xl border px-4 py-3 ${theme === 'dark' ? 'border-white/10 bg-slate-900/40' : 'border-gray-300 bg-white'} flex flex-wrap items-center justify-between gap-4`}>
          <div className="flex flex-wrap items-center gap-2">
            {/* Tag Filter */}
            {getAllTags().length > 0 && (
              <>
                <span className={`text-xs font-medium uppercase tracking-wide ${theme === 'dark' ? 'text-slate-400' : 'text-gray-600'}`}>
                  Filter by tag:
                </span>
                <button
                  onClick={() => setSelectedTag('')}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    selectedTag === ''
                      ? 'bg-indigo-500 text-white ring-2 ring-indigo-400'
                      : theme === 'dark'
                      ? 'bg-slate-800 text-slate-300 ring-1 ring-white/10 hover:bg-slate-700'
                      : 'bg-gray-200 text-gray-700 ring-1 ring-gray-300 hover:bg-gray-300'
                  }`}
                >
                  All
                </button>
                {getAllTags().map((tag) => (
                  <button
                    key={tag}
                    onClick={() => setSelectedTag(selectedTag === tag ? '' : tag)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      selectedTag === tag
                        ? 'bg-indigo-500 text-white ring-2 ring-indigo-400'
                        : theme === 'dark'
                        ? 'bg-slate-800 text-slate-300 ring-1 ring-white/10 hover:bg-slate-700'
                        : 'bg-gray-200 text-gray-700 ring-1 ring-gray-300 hover:bg-gray-300'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setShowTrash(false);
                setShowArchived(false);
                setShowPinned(false);
                setShowDueOnly(false);
                setShowFavoritesOnly(false);
                setSelectedTag('');
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                !showTrash && !showArchived && !showPinned
                  ? 'bg-emerald-500 text-white ring-2 ring-emerald-400'
                  : theme === 'dark'
                  ? 'bg-slate-800 text-slate-300 ring-1 ring-white/10 hover:bg-slate-700'
                  : 'bg-gray-200 text-gray-700 ring-1 ring-gray-300 hover:bg-gray-300'
              }`}
            >
              Canvas
            </button>

            {/* Favorites Filter (only filters the notes grid on the right) */}
            <button
              onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
              disabled={showTrash}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                showFavoritesOnly
                  ? 'bg-yellow-500 text-white ring-2 ring-yellow-400'
                  : theme === 'dark'
                  ? 'bg-slate-800 text-slate-300 ring-1 ring-white/10 hover:bg-slate-700'
                  : 'bg-gray-200 text-gray-700 ring-1 ring-gray-300 hover:bg-gray-300'
              } ${showTrash ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              Favorites
              {allNotes.filter((note) => note.favorite === true).length > 0 && (
                <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  showFavoritesOnly
                    ? 'bg-yellow-600 text-white'
                    : theme === 'dark'
                    ? 'bg-slate-700 text-yellow-400'
                    : 'bg-gray-300 text-yellow-600'
                }`}>
                  {allNotes.filter((note) => note.favorite).length}
                </span>
              )}
            </button>

            <button
              onClick={() => {
                setShowTrash(false);
                setShowPinned(false);
                setShowDueOnly(false);
                setShowArchived((prev) => !prev);
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                showArchived
                  ? 'bg-purple-500 text-white ring-2 ring-purple-400'
                  : theme === 'dark'
                  ? 'bg-slate-800 text-slate-300 ring-1 ring-white/10 hover:bg-slate-700'
                  : 'bg-gray-200 text-gray-700 ring-1 ring-gray-300 hover:bg-gray-300'
              }`}
            >
              Archived
            </button>

            <button
              onClick={() => {
                setShowTrash((prev) => !prev);
                setShowArchived(false);
                setShowPinned(false);
                setShowDueOnly(false);
                setShowFavoritesOnly(false);
                setSelectedTag('');
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                showTrash
                  ? 'bg-rose-500 text-white ring-2 ring-rose-400'
                  : theme === 'dark'
                  ? 'bg-slate-800 text-slate-300 ring-1 ring-white/10 hover:bg-slate-700'
                  : 'bg-gray-200 text-gray-700 ring-1 ring-gray-300 hover:bg-gray-300'
              }`}
            >
              Trash
            </button>

            <button
              onClick={() => {
                setShowTrash(false);
                setShowArchived(false);
                setShowDueOnly(false);
                setShowPinned((prev) => !prev);
                setShowFavoritesOnly(false);
                setSelectedTag('');
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                showPinned
                  ? 'bg-cyan-500 text-white ring-2 ring-cyan-400'
                  : theme === 'dark'
                  ? 'bg-slate-800 text-slate-300 ring-1 ring-white/10 hover:bg-slate-700'
                  : 'bg-gray-200 text-gray-700 ring-1 ring-gray-300 hover:bg-gray-300'
              }`}
            >
              Pinned
            </button>

            {/* Sort Dropdown */}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium outline-none transition ${
                theme === 'dark'
                  ? 'border-white/10 bg-slate-800 text-slate-300 hover:bg-slate-700'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="alphabetical">Alphabetical</option>
              <option value="favorites">Favorites First</option>
            </select>

            {/* Export Buttons */}
            <div className="flex gap-1">
              <button
                onClick={() => exportNotes('json')}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  theme === 'dark'
                    ? 'border-white/10 bg-slate-800 text-slate-300 hover:bg-slate-700'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
                title="Export as JSON"
              >
                JSON
              </button>
              <button
                onClick={() => exportNotes('markdown')}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  theme === 'dark'
                    ? 'border-white/10 bg-slate-800 text-slate-300 hover:bg-slate-700'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
                title="Export as Markdown"
              >
                MD
              </button>
            </div>
          </div>
        </div>

        {/* Main content: form + notes (two-column layout that stays the same always) */}
        <main className="flex flex-1 flex-col gap-6 lg:flex-row lg:items-stretch">
          {/* Create Note Card (left column) */}
          <section className="flex w-full flex-col lg:w-[32%]">
            <div className={`relative flex-1 overflow-hidden rounded-2xl border p-5 backdrop-blur-md ${
              theme === 'dark'
                ? 'border-white/10 bg-slate-900/60'
                : 'border-gray-300 bg-white'
            }`}>
              <div className="relative z-10">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className={`text-lg font-semibold ${theme === 'dark' ? 'text-slate-50' : 'text-gray-900'}`}>
                      New study note
                    </h2>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${
                    theme === 'dark'
                      ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/30'
                      : 'bg-emerald-100 text-emerald-700 ring-emerald-300'
                  }`}>
                    Organise knowledge
                  </span>
                </div>

                <form onSubmit={handleCreateNote} className="space-y-4">
                  <div>
                    <label className={`mb-1.5 block text-xs font-medium uppercase tracking-wide ${
                      theme === 'dark' ? 'text-slate-300' : 'text-gray-700'
                    }`}>
                      Title
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className={`w-full rounded-xl border px-3 py-2 text-sm outline-none transition focus:ring-2 ${
                        theme === 'dark'
                          ? 'border-white/10 bg-slate-950/60 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:ring-indigo-500/60'
                          : 'border-gray-300 bg-gray-50 text-gray-900 placeholder:text-gray-500 focus:border-indigo-500 focus:ring-indigo-500/60'
                      }`}
                      placeholder="e.g. React hooks overview"
                      required
                    />
                  </div>
                  <div>
                    <label className={`mb-1.5 block text-xs font-medium uppercase tracking-wide ${
                      theme === 'dark' ? 'text-slate-300' : 'text-gray-700'
                    }`}>
                      Content
                    </label>
                    <textarea
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      className={`min-h-[120px] w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none transition focus:ring-2 ${
                        theme === 'dark'
                          ? 'border-white/10 bg-slate-950/60 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:ring-indigo-500/60'
                          : 'border-gray-300 bg-gray-50 text-gray-900 placeholder:text-gray-500 focus:border-indigo-500 focus:ring-indigo-500/60'
                      }`}
                      placeholder="Summarise the key ideas, formulas, or steps…"
                      rows="4"
                      required
                    />
                    {content && (
                      <p className={`mt-1 text-[10px] ${theme === 'dark' ? 'text-slate-500' : 'text-gray-500'}`}>
                        {getWordCount(content).words} words • {getWordCount(content).characters} characters
                      </p>
                    )}
                  </div>
                  <div>
                    <label className={`mb-1.5 block text-xs font-medium uppercase tracking-wide ${
                      theme === 'dark' ? 'text-slate-300' : 'text-gray-700'
                    }`}>
                      Tags
                      <span className={`ml-1 text-[11px] font-normal ${
                        theme === 'dark' ? 'text-slate-400' : 'text-gray-500'
                      }`}>
                        (comma separated)
                      </span>
                    </label>
                    <input
                      type="text"
                      value={tags}
                      onChange={(e) => setTags(e.target.value)}
                      className={`w-full rounded-xl border px-3 py-2 text-sm outline-none transition focus:ring-2 ${
                        theme === 'dark'
                          ? 'border-white/10 bg-slate-950/60 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:ring-indigo-500/60'
                          : 'border-gray-300 bg-gray-50 text-gray-900 placeholder:text-gray-500 focus:border-indigo-500 focus:ring-indigo-500/60'
                      }`}
                      placeholder="algorithms, exam, revision"
                    />
                  </div>
                  <div>
                    <label className={`mb-1.5 block text-xs font-medium uppercase tracking-wide ${
                      theme === 'dark' ? 'text-slate-300' : 'text-gray-700'
                    }`}>
                      Reminder time
                    </label>
                    <input
                      type="datetime-local"
                      value={reminderAt}
                      onChange={(e) => setReminderAt(e.target.value)}
                      className={`w-full rounded-xl border px-3 py-2 text-sm outline-none transition focus:ring-2 ${
                        theme === 'dark'
                          ? 'border-white/10 bg-slate-950/60 text-slate-100 focus:border-indigo-400 focus:ring-indigo-500/60'
                          : 'border-gray-300 bg-gray-50 text-gray-900 focus:border-indigo-500 focus:ring-indigo-500/60'
                      }`}
                    />
                  </div>
                  <button
                    type="submit"
                    className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-indigo-400"
                  >
                    <span>Save note</span>
                  </button>
                </form>

                <div className={`my-4 border-t ${theme === 'dark' ? 'border-white/10' : 'border-gray-200'}`} />

                <form onSubmit={handleCsvImport} className="space-y-3">
                  <label className={`block text-xs font-medium uppercase tracking-wide ${
                    theme === 'dark' ? 'text-slate-300' : 'text-gray-700'
                  }`}>
                    Bulk Import CSV
                  </label>
                  <input
                    ref={csvInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className={`w-full rounded-xl border px-3 py-2 text-sm outline-none transition file:mr-3 file:rounded-lg file:border-0 file:px-3 file:py-1.5 file:text-xs file:font-semibold ${
                      theme === 'dark'
                        ? 'border-white/10 bg-slate-950/60 text-slate-200 file:bg-indigo-500/30 file:text-indigo-100 hover:file:bg-indigo-500/40'
                        : 'border-gray-300 bg-gray-50 text-gray-900 file:bg-indigo-100 file:text-indigo-700 hover:file:bg-indigo-200'
                    }`}
                  />
                  <p className={`text-[11px] ${theme === 'dark' ? 'text-slate-400' : 'text-gray-600'}`}>
                    Required columns: <span className="font-semibold">title</span>, <span className="font-semibold">content</span>. Optional: tags, favorite, pinned, archived, reminderAt.
                  </p>
                  <button
                    type="submit"
                    disabled={importingCsv}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {importingCsv ? 'Importing...' : 'Upload CSV & Import'}
                  </button>
                </form>
              </div>
            </div>
          </section>

          {/* Notes list (right column, filtered by favorites when enabled) */}
          <section className="flex w-full flex-col lg:w-[68%]">
            {!showTrash && dueReminders.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowDueOnly((prev) => !prev);
                  setShowTrash(false);
                  setShowArchived(false);
                  setShowPinned(false);
                  setShowFavoritesOnly(false);
                  setSelectedTag('');
                }}
                className={`mb-3 w-full rounded-xl border px-3 py-2 text-left text-xs transition ${
                theme === 'dark'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-700'
              } ${showDueOnly ? 'ring-2 ring-amber-400/70' : ''}`}
              >
                <span className="font-semibold">Reminder:</span> You have {dueReminders.length} note(s) due.
                <span className="ml-2 underline">{showDueOnly ? 'Show all notes' : 'Show due notes'}</span>
              </button>
            )}

            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h2 className={`text-base font-semibold ${theme === 'dark' ? 'text-slate-100' : 'text-gray-900'}`}>
                  {showTrash
                    ? 'Trash notes'
                    : showArchived
                    ? 'Archived notes'
                    : showPinned
                    ? 'Pinned notes'
                    : showDueOnly
                    ? 'Due reminder notes'
                    : 'Your active notes'}
                </h2>
                <p className={`text-xs ${theme === 'dark' ? 'text-slate-400' : 'text-gray-600'}`}>
                  {notes.length === 0
                    ? showTrash
                      ? 'Trash is empty.'
                      : "No notes yet — start by capturing your first insight."
                    : `${notes.length} note${notes.length > 1 ? "s" : ""} in this space`}
                </p>
              </div>
            </div>

            <div className={`relative flex-1 rounded-2xl border p-5 ${
              theme === 'dark'
                ? 'border-white/10 bg-slate-950/50'
                : 'border-gray-300 bg-white'
            }`}>
              {loading ? (
                <div className="flex min-h-[280px] flex-col items-center justify-center gap-4 text-sm">
                  <span className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
                  <p className={`${theme === 'dark' ? 'text-slate-300' : 'text-gray-700'}`}>Loading notes...</p>
                </div>
              ) : notes.length === 0 ? (
                <div className={`flex h-40 flex-col items-center justify-center gap-2 text-center text-sm ${
                  theme === 'dark' ? 'text-slate-400' : 'text-gray-600'
                }`}>
                  <p className="font-medium">
                    {searchQuery
                      ? "No notes match your current search."
                      : "Your canvas is clean."}
                  </p>
                  <p className={`max-w-sm text-xs ${
                    theme === 'dark' ? 'text-slate-500' : 'text-gray-500'
                  }`}>
                    {searchQuery
                      ? "Try a different keyword, or clear the search box."
                      : "Add tags like \"exam\", \"project\", or \"concepts\" to group related ideas."}
                  </p>
                </div>
              ) : Array.isArray(notes) && notes.length > 0 ? (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-2">
                  {notes.map((note, index) => (
                    <article
                      id={`note-${note._id}`}
                      key={note._id}
                      className={`note-card-enter note-card-shine group relative flex flex-col overflow-hidden rounded-2xl border p-4 text-sm transition ${
                        theme === 'dark'
                          ? 'border-white/10 bg-slate-900/70 hover:border-white/20'
                          : 'border-gray-300 bg-white hover:border-gray-400'
                      } ${note.favorite === true ? 'ring-1 ring-yellow-500/30' : ''}`}
                      style={{ animationDelay: `${Math.min(index * 45, 350)}ms` }}
                    >
                      <div className="relative z-10 flex items-start justify-between gap-2">
                        <div className="flex-1 flex items-start gap-2">
                          {!note.isDeleted && (
                            <button
                              onClick={() => handleToggleFavorite(note._id, note.favorite === true)}
                              className={`flex-shrink-0 transition-all duration-200 ${
                                note.favorite === true
                                  ? 'text-yellow-500 scale-110'
                                  : theme === 'dark'
                                  ? 'text-slate-400 border border-slate-500 rounded-full p-0.5 hover:border-yellow-500 hover:text-yellow-500'
                                  : 'text-gray-400 border border-gray-300 rounded-full p-0.5 hover:border-yellow-500 hover:text-yellow-500'
                              }`}
                              title={note.favorite === true ? 'Remove from favorites' : 'Add to favorites'}
                            >
                              {note.favorite === true ? (
                                <span className="text-lg">⭐</span>
                              ) : (
                                <span className="text-sm">
                                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor" className="w-4 h-4">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" />
                                  </svg>
                                </span>
                              )}
                            </button>
                          )}
                          <h3 className={`line-clamp-2 flex-1 text-sm font-semibold ${theme === 'dark' ? 'text-slate-50' : 'text-gray-900'}`}>
                            {note.title}
                          </h3>
                        </div>
                        <div className="flex gap-1">
                          {note.isDeleted ? (
                            <>
                              <button
                                onClick={() => handleRestoreNote(note._id)}
                                className={`rounded-full px-1.5 py-0.5 text-xs ring-1 transition ${
                                  theme === 'dark'
                                    ? 'bg-slate-900/80 text-slate-300 ring-white/10 hover:bg-emerald-600/80 hover:text-white'
                                    : 'bg-gray-100 text-gray-600 ring-gray-300 hover:bg-emerald-600 hover:text-white'
                                }`}
                                title="Restore note"
                              >
                                ↩
                              </button>
                              <button
                                onClick={() => handlePermanentDelete(note._id)}
                                disabled={deletingNoteId === note._id}
                                className={`rounded-full px-1.5 py-0.5 text-xs ring-1 transition disabled:opacity-50 disabled:cursor-not-allowed ${
                                  theme === 'dark'
                                    ? 'bg-slate-900/80 text-slate-400 ring-white/10 hover:bg-red-600/80 hover:text-white'
                                    : 'bg-gray-100 text-gray-600 ring-gray-300 hover:bg-red-600 hover:text-white'
                                }`}
                                title="Delete permanently"
                              >
                                {deletingNoteId === note._id ? '...' : '✖'}
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => handleTogglePin(note._id, note.isPinned === true)}
                                className={`rounded-full px-1.5 py-0.5 text-xs ring-1 transition ${
                                  note.isPinned
                                    ? 'bg-cyan-500 text-white ring-cyan-400'
                                    : theme === 'dark'
                                    ? 'bg-slate-900/80 text-slate-400 ring-white/10 hover:bg-cyan-600/80 hover:text-white'
                                    : 'bg-gray-100 text-gray-600 ring-gray-300 hover:bg-cyan-600 hover:text-white'
                                }`}
                                title={note.isPinned ? 'Unpin note' : 'Pin note'}
                              >
                                📌
                              </button>
                              <button
                                onClick={() => handleToggleArchive(note._id, note.isArchived === true)}
                                className={`rounded-full px-1.5 py-0.5 text-xs ring-1 transition ${
                                  note.isArchived
                                    ? 'bg-purple-500 text-white ring-purple-400'
                                    : theme === 'dark'
                                    ? 'bg-slate-900/80 text-slate-400 ring-white/10 hover:bg-purple-600/80 hover:text-white'
                                    : 'bg-gray-100 text-gray-600 ring-gray-300 hover:bg-purple-600 hover:text-white'
                                }`}
                                title={note.isArchived ? 'Unarchive note' : 'Archive note'}
                              >
                                🗂
                              </button>
                              <button
                                onClick={() => handleEditClick(note)}
                                disabled={updatingNoteId === note._id || deletingNoteId === note._id}
                                className={`rounded-full px-1.5 py-0.5 text-xs ring-1 transition disabled:opacity-50 disabled:cursor-not-allowed ${
                                  theme === 'dark'
                                    ? 'bg-slate-900/80 text-slate-400 ring-white/10 hover:bg-indigo-600/80 hover:text-white hover:ring-indigo-400/80'
                                    : 'bg-gray-100 text-gray-600 ring-gray-300 hover:bg-indigo-600 hover:text-white hover:ring-indigo-400'
                                }`}
                                title="Edit note"
                              >
                                ✏️
                              </button>
                              <button
                                onClick={() => handleDeleteClick(note._id, note.title)}
                                disabled={deletingNoteId === note._id || updatingNoteId === note._id}
                                className={`rounded-full px-1.5 py-0.5 text-xs ring-1 transition disabled:opacity-50 disabled:cursor-not-allowed ${
                                  theme === 'dark'
                                    ? 'bg-slate-900/80 text-slate-400 ring-white/10 hover:bg-red-600/80 hover:text-white hover:ring-red-400/80'
                                    : 'bg-gray-100 text-gray-600 ring-gray-300 hover:bg-red-600 hover:text-white hover:ring-red-400'
                                }`}
                                title="Move to trash"
                              >
                                {deletingNoteId === note._id ? (
                                  <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-slate-400 border-t-transparent" />
                                ) : (
                                  '×'
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <p className={`mt-2 line-clamp-5 flex-1 whitespace-pre-wrap text-xs leading-relaxed ${theme === 'dark' ? 'text-slate-300' : 'text-gray-700'}`}>
                        {note.content}
                      </p>

                      {/* Word Count */}
                      <div className={`mt-2 text-[10px] ${theme === 'dark' ? 'text-slate-500' : 'text-gray-500'}`}>
                        {getWordCount(note.content).words} words • {getWordCount(note.content).characters} chars
                      </div>

                      {note.reminderAt && !note.isDeleted && (
                        <div className={`mt-2 inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          new Date(note.reminderAt) <= new Date()
                            ? 'bg-amber-500 text-white'
                            : theme === 'dark'
                            ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/30'
                            : 'bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300'
                        }`}>
                          ⏰ {new Date(note.reminderAt).toLocaleString()}
                        </div>
                      )}

                      {note.tags && note.tags.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {note.tags.map((tag, index) => (
                            <button
                              key={index}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedTag(selectedTag === tag ? '' : tag);
                              }}
                              className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-indigo-200 ring-1 ring-indigo-400/30 transition hover:bg-indigo-500/20 hover:ring-indigo-400/50 cursor-pointer"
                              title={`Filter by ${tag}`}
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className={`mt-3 flex items-center justify-between text-[11px] ${theme === 'dark' ? 'text-slate-400' : 'text-gray-500'}`}>
                        <div className="flex items-center gap-2">
                          <span>🕒</span>
                          <span className="font-medium" title={new Date(note.createdAt).toLocaleString()}>
                            {formatTimestamp(note.createdAt)}
                          </span>
                        </div>
                        <span className="text-[10px]" title={new Date(note.updatedAt || note.createdAt).toLocaleString()}>
                          Updated {formatTimestamp(note.updatedAt || note.createdAt)}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="flex h-40 flex-col items-center justify-center gap-2 text-center text-sm text-slate-400">
                  <p className="font-medium">Error loading notes</p>
                  <p className="max-w-sm text-xs text-slate-500">
                    Please check your MongoDB connection and try again.
                  </p>
                </div>
              )}
            </div>
          </section>
        </main>
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && noteToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className={`mx-4 w-full max-w-md rounded-2xl border p-6 shadow-2xl ${
            theme === 'dark'
              ? 'border-white/10 bg-slate-900'
              : 'border-gray-200 bg-white'
          }`}>
            <div className="mb-4">
              <h3 className={`text-lg font-semibold ${theme === 'dark' ? 'text-slate-50' : 'text-gray-900'}`}>Delete Note?</h3>
              <p className={`mt-2 text-sm ${theme === 'dark' ? 'text-slate-400' : 'text-gray-600'}`}>
                Move <span className={`font-medium ${theme === 'dark' ? 'text-slate-300' : 'text-gray-800'}`}>&quot;{noteToDelete.title}&quot;</span> to trash? You can restore it later from Trash.
              </p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={handleDeleteCancel}
                disabled={deletingNoteId === noteToDelete.id}
                className={`flex-1 rounded-xl border px-4 py-2.5 text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed ${
                  theme === 'dark'
                    ? 'border-white/10 bg-slate-800 text-slate-300 hover:bg-slate-700'
                    : 'border-gray-300 bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteConfirm}
                disabled={deletingNoteId === noteToDelete.id}
                className="flex-1 rounded-xl bg-gradient-to-r from-red-600 to-red-700 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-red-600/40 transition hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {deletingNoteId === noteToDelete.id ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    Moving...
                  </span>
                ) : (
                  'Move to Trash'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Note Modal */}
      {showEditModal && editingNote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className={`mx-auto w-full max-w-2xl rounded-2xl border p-6 shadow-2xl ${
            theme === 'dark'
              ? 'border-white/10 bg-slate-900'
              : 'border-gray-200 bg-white'
          }`}>
            <div className="mb-6">
              <h3 className={`text-xl font-semibold ${theme === 'dark' ? 'text-slate-50' : 'text-gray-900'}`}>Edit Note</h3>
              <p className={`mt-1 text-sm ${theme === 'dark' ? 'text-slate-400' : 'text-gray-600'}`}>
                Update your note content, title, and tags
              </p>
            </div>
            <form onSubmit={handleUpdateNote} className="space-y-4">
              <div>
                <label className={`mb-1.5 block text-xs font-medium uppercase tracking-wide ${
                  theme === 'dark' ? 'text-slate-300' : 'text-gray-700'
                }`}>
                  Title
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className={`w-full rounded-xl border px-4 py-2.5 text-sm outline-none transition focus:ring-2 ${
                    theme === 'dark'
                      ? 'border-white/10 bg-slate-950/60 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:ring-indigo-500/60'
                      : 'border-gray-300 bg-gray-50 text-gray-900 placeholder:text-gray-500 focus:border-indigo-500 focus:ring-indigo-500/60'
                  }`}
                  placeholder="Enter note title"
                  required
                  disabled={updatingNoteId === editingNote._id}
                />
              </div>
              <div>
                <label className={`mb-1.5 block text-xs font-medium uppercase tracking-wide ${
                  theme === 'dark' ? 'text-slate-300' : 'text-gray-700'
                }`}>
                  Content
                </label>
                <textarea
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className={`min-h-[200px] w-full resize-none rounded-xl border px-4 py-2.5 text-sm outline-none transition focus:ring-2 ${
                    theme === 'dark'
                      ? 'border-white/10 bg-slate-950/60 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:ring-indigo-500/60'
                      : 'border-gray-300 bg-gray-50 text-gray-900 placeholder:text-gray-500 focus:border-indigo-500 focus:ring-indigo-500/60'
                  }`}
                  placeholder="Enter note content"
                  rows="6"
                  required
                  disabled={updatingNoteId === editingNote._id}
                />
                {editContent && (
                  <p className={`mt-1 text-[10px] ${theme === 'dark' ? 'text-slate-500' : 'text-gray-500'}`}>
                    {getWordCount(editContent).words} words • {getWordCount(editContent).characters} characters
                  </p>
                )}
              </div>
              <div>
                <label className={`mb-1.5 block text-xs font-medium uppercase tracking-wide ${
                  theme === 'dark' ? 'text-slate-300' : 'text-gray-700'
                }`}>
                  Tags
                  <span className={`ml-1 text-[11px] font-normal ${
                    theme === 'dark' ? 'text-slate-400' : 'text-gray-500'
                  }`}>
                    (comma separated)
                  </span>
                </label>
                <input
                  type="text"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  className={`w-full rounded-xl border px-4 py-2.5 text-sm outline-none transition focus:ring-2 ${
                    theme === 'dark'
                      ? 'border-white/10 bg-slate-950/60 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:ring-indigo-500/60'
                      : 'border-gray-300 bg-gray-50 text-gray-900 placeholder:text-gray-500 focus:border-indigo-500 focus:ring-indigo-500/60'
                  }`}
                  placeholder="algorithms, exam, revision"
                  disabled={updatingNoteId === editingNote._id}
                />
              </div>
              <div>
                <label className={`mb-1.5 block text-xs font-medium uppercase tracking-wide ${
                  theme === 'dark' ? 'text-slate-300' : 'text-gray-700'
                }`}>
                  Reminder time
                </label>
                <input
                  type="datetime-local"
                  value={editReminderAt}
                  onChange={(e) => setEditReminderAt(e.target.value)}
                  className={`w-full rounded-xl border px-4 py-2.5 text-sm outline-none transition focus:ring-2 ${
                    theme === 'dark'
                      ? 'border-white/10 bg-slate-950/60 text-slate-100 focus:border-indigo-400 focus:ring-indigo-500/60'
                      : 'border-gray-300 bg-gray-50 text-gray-900 focus:border-indigo-500 focus:ring-indigo-500/60'
                  }`}
                  disabled={updatingNoteId === editingNote._id}
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleEditCancel}
                  disabled={updatingNoteId === editingNote._id}
                  className={`flex-1 rounded-xl border px-4 py-2.5 text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed ${
                    theme === 'dark'
                      ? 'border-white/10 bg-slate-800 text-slate-300 hover:bg-slate-700'
                      : 'border-gray-300 bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updatingNoteId === editingNote._id}
                  className="flex-1 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/40 transition hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {updatingNoteId === editingNote._id ? (
                    <span className="flex items-center justify-center gap-2">
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      Updating...
                    </span>
                  ) : (
                    'Update Note'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}
