"use client";

import { useState, useCallback, useRef, useEffect } from "react";

// ── Types ──

interface Comment {
	id: string;
	skillId: string;
	parentId: string | null;
	userId: string;
	userName: string | null;
	body: string;
	replyCount: number;
	createdAt: string;
	updatedAt: string | null;
}

interface Pagination {
	page: number;
	pageSize: number;
	totalCount: number;
	totalPages: number;
	hasNext: boolean;
	hasPrev: boolean;
}

interface MentionUser {
	clerkId: string;
	name: string;
}

interface CommentsSectionProps {
	skillId: string;
	initialComments: Comment[];
	initialPagination: Pagination;
	isSignedIn: boolean;
	currentUserId: string | null;
	isAdmin: boolean;
}

// ── Helpers ──

function timeAgo(dateStr: string): string {
	const now = Date.now();
	const date = new Date(dateStr).getTime();
	const diff = now - date;
	const seconds = Math.floor(diff / 1000);
	const minutes = Math.floor(seconds / 60);
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);

	if (seconds < 60) return "just now";
	if (minutes < 60) return `${minutes}m ago`;
	if (hours < 24) return `${hours}h ago`;
	if (days < 30) return `${days}d ago`;
	return new Date(dateStr).toLocaleDateString();
}

function avatarColor(name: string): string {
	const colors = [
		"bg-blue-500", "bg-green-500", "bg-purple-500", "bg-orange-500",
		"bg-pink-500", "bg-teal-500", "bg-indigo-500", "bg-red-400",
	];
	let hash = 0;
	for (let i = 0; i < name.length; i++) {
		hash = name.charCodeAt(i) + ((hash << 5) - hash);
	}
	return colors[Math.abs(hash) % colors.length];
}

/** Render comment body with @mentions highlighted */
function renderBody(text: string) {
	// Match @Name patterns — supports multi-word names like @Fabian Baier
	const parts = text.split(/(@\w[\w\s]{0,30}?\w(?=\s|$|[.,!?;:)])|@\w+)/g);
	return parts.map((part, i) => {
		if (part && part.startsWith("@")) {
			return (
				<span
					key={i}
					className="bg-[#e8654a]/10 text-[#e8654a] font-medium rounded px-0.5"
				>
					{part}
				</span>
			);
		}
		return part;
	});
}

// ── MentionTextarea ──

function MentionTextarea({
	value,
	onChange,
	placeholder,
	maxLength,
	rows,
	autoFocus,
}: {
	value: string;
	onChange: (v: string) => void;
	placeholder: string;
	maxLength: number;
	rows: number;
	autoFocus?: boolean;
}) {
	const textareaRef = useRef<HTMLTextAreaElement>(null);
	const dropdownRef = useRef<HTMLDivElement>(null);
	const [mentionQuery, setMentionQuery] = useState<string | null>(null);
	const [mentionUsers, setMentionUsers] = useState<MentionUser[]>([]);
	const [mentionIndex, setMentionIndex] = useState(0);
	const [mentionStart, setMentionStart] = useState(0);
	const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

	// Detect @ trigger on input change
	function handleInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
		const newValue = e.target.value;
		onChange(newValue);

		const cursorPos = e.target.selectionStart ?? newValue.length;
		const textBeforeCursor = newValue.slice(0, cursorPos);

		// Find the last @ that starts a mention (after a space or at start)
		const match = textBeforeCursor.match(/(?:^|[\s])@(\w*)$/);
		if (match) {
			const query = match[1];
			const atPos = textBeforeCursor.lastIndexOf("@");
			setMentionStart(atPos);
			setMentionQuery(query);
			setMentionIndex(0);
			fetchMentionUsers(query);
		} else {
			setMentionQuery(null);
			setMentionUsers([]);
		}
	}

	function fetchMentionUsers(query: string) {
		if (debounceRef.current) clearTimeout(debounceRef.current);
		if (query.length === 0) {
			setMentionUsers([]);
			return;
		}
		debounceRef.current = setTimeout(async () => {
			try {
				const res = await fetch(`/api/v1/users/search?q=${encodeURIComponent(query)}`);
				if (res.ok) {
					const data = await res.json();
					setMentionUsers(data.users ?? []);
				}
			} catch {
				// silently fail
			}
		}, 300);
	}

	function insertMention(user: MentionUser) {
		const before = value.slice(0, mentionStart);
		const after = value.slice(
			(textareaRef.current?.selectionStart ?? mentionStart) + (mentionQuery?.length ?? 0) + 1
		);
		// +1 for the "@" character; we'll re-add it in the inserted text
		const mention = `@${user.name} `;
		const newValue = before + mention + after;
		onChange(newValue);
		setMentionQuery(null);
		setMentionUsers([]);

		// Restore focus with cursor after the mention
		requestAnimationFrame(() => {
			if (textareaRef.current) {
				textareaRef.current.focus();
				const pos = before.length + mention.length;
				textareaRef.current.setSelectionRange(pos, pos);
			}
		});
	}

	function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
		if (mentionQuery !== null && mentionUsers.length > 0) {
			if (e.key === "ArrowDown") {
				e.preventDefault();
				setMentionIndex((prev) => Math.min(prev + 1, mentionUsers.length - 1));
			} else if (e.key === "ArrowUp") {
				e.preventDefault();
				setMentionIndex((prev) => Math.max(prev - 1, 0));
			} else if (e.key === "Enter" || e.key === "Tab") {
				e.preventDefault();
				insertMention(mentionUsers[mentionIndex]);
			} else if (e.key === "Escape") {
				setMentionQuery(null);
				setMentionUsers([]);
			}
		}
	}

	// Close mention dropdown on click outside
	useEffect(() => {
		function handleClickOutside(e: MouseEvent) {
			if (
				dropdownRef.current &&
				!dropdownRef.current.contains(e.target as Node) &&
				textareaRef.current &&
				!textareaRef.current.contains(e.target as Node)
			) {
				setMentionQuery(null);
				setMentionUsers([]);
			}
		}
		document.addEventListener("mousedown", handleClickOutside);
		return () => document.removeEventListener("mousedown", handleClickOutside);
	}, []);

	return (
		<div className="relative">
			<textarea
				ref={textareaRef}
				value={value}
				onChange={handleInput}
				onKeyDown={handleKeyDown}
				placeholder={placeholder}
				rows={rows}
				maxLength={maxLength}
				autoFocus={autoFocus}
				className="w-full px-4 py-3 rounded-xl bg-white border border-gray-300 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#e8654a] focus:ring-1 focus:ring-[#e8654a]/20 resize-none text-sm"
			/>

			{/* Mention autocomplete dropdown */}
			{mentionQuery !== null && mentionUsers.length > 0 && (
				<div
					ref={dropdownRef}
					className="absolute z-50 left-0 mt-1 w-64 bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden"
				>
					{mentionUsers.map((user, i) => (
						<button
							key={user.clerkId}
							type="button"
							onMouseDown={(e) => {
								e.preventDefault(); // prevent textarea blur
								insertMention(user);
							}}
							className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors ${
								i === mentionIndex ? "bg-[#e8654a]/10 text-[#e8654a]" : "text-gray-700 hover:bg-gray-50"
							}`}
						>
							<div
								className={`w-6 h-6 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 ${avatarColor(user.name)}`}
							>
								{user.name[0]?.toUpperCase() ?? "?"}
							</div>
							<span>{user.name}</span>
						</button>
					))}
				</div>
			)}
		</div>
	);
}

// ── CommentForm ──

function CommentForm({
	skillId,
	parentId,
	placeholder,
	onSubmitted,
	onCancel,
	autoFocus,
}: {
	skillId: string;
	parentId?: string;
	placeholder: string;
	onSubmitted: (comment: Comment) => void;
	onCancel?: () => void;
	autoFocus?: boolean;
}) {
	const [body, setBody] = useState("");
	const [posting, setPosting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function handleSubmit(e: React.FormEvent) {
		e.preventDefault();
		if (!body.trim()) return;

		setPosting(true);
		setError(null);

		try {
			const res = await fetch("/api/v1/comments", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					skillId,
					body: body.trim(),
					...(parentId ? { parentId } : {}),
				}),
			});

			const data = await res.json();
			if (!res.ok) {
				throw new Error(data.error ?? `Failed (${res.status})`);
			}

			onSubmitted(data.comment);
			setBody("");
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to post comment");
		} finally {
			setPosting(false);
		}
	}

	return (
		<form onSubmit={handleSubmit} className="mb-4">
			<MentionTextarea
				value={body}
				onChange={setBody}
				placeholder={placeholder}
				maxLength={2000}
				rows={parentId ? 2 : 3}
				autoFocus={autoFocus}
			/>
			<div className="flex items-center justify-between mt-2">
				<span className="text-xs text-gray-400">
					{body.length}/2000
				</span>
				<div className="flex gap-2">
					{onCancel && (
						<button
							type="button"
							onClick={onCancel}
							className="px-3 py-1.5 text-sm text-gray-500 hover:text-gray-700 transition-colors"
						>
							Cancel
						</button>
					)}
					<button
						type="submit"
						disabled={posting || !body.trim()}
						className="px-4 py-2 bg-[#e8654a] text-white text-sm font-medium rounded-lg hover:bg-[#d4553b] transition-colors disabled:opacity-50"
					>
						{posting ? "Posting..." : parentId ? "Reply" : "Comment"}
					</button>
				</div>
			</div>
			{error && (
				<p className="text-xs text-red-600 mt-1">{error}</p>
			)}
		</form>
	);
}

// ── CommentItem ──

function CommentItem({
	comment,
	currentUserId,
	isAdmin,
	isSignedIn,
	skillId,
	onDelete,
	onReplySubmitted,
}: {
	comment: Comment;
	currentUserId: string | null;
	isAdmin: boolean;
	isSignedIn: boolean;
	skillId: string;
	onDelete: (commentId: string, parentId: string | null) => void;
	onReplySubmitted: (reply: Comment, parentId: string) => void;
}) {
	const [showReplyForm, setShowReplyForm] = useState(false);
	const [deleting, setDeleting] = useState(false);

	const displayName = comment.userName || "Anonymous";
	const initial = displayName[0]?.toUpperCase() ?? "?";
	const canDelete = (currentUserId && comment.userId === currentUserId) || isAdmin;

	async function handleDelete() {
		setDeleting(true);
		try {
			const res = await fetch(`/api/v1/comments?id=${comment.id}`, {
				method: "DELETE",
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.error ?? `Failed (${res.status})`);
			}
			onDelete(comment.id, comment.parentId);
		} catch {
			// silently fail
		} finally {
			setDeleting(false);
		}
	}

	return (
		<div className="p-4 rounded-xl border border-gray-200 bg-white">
			<div className="flex items-start gap-3">
				{/* Avatar */}
				<div
					className={`w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 ${avatarColor(displayName)}`}
				>
					{initial}
				</div>

				<div className="flex-1 min-w-0">
					{/* Header */}
					<div className="flex items-center gap-2">
						<span className="text-sm font-medium text-gray-900">
							{displayName}
						</span>
						<span className="text-xs text-gray-400">
							{timeAgo(comment.createdAt)}
						</span>
						{/* Actions: reply + delete */}
						<div className="ml-auto flex items-center gap-2">
							{isSignedIn && !comment.parentId && (
								<button
									onClick={() => setShowReplyForm((prev) => !prev)}
									className="text-xs text-gray-400 hover:text-[#e8654a] transition-colors"
								>
									Reply
								</button>
							)}
							{canDelete && (
								<button
									onClick={handleDelete}
									disabled={deleting}
									className="text-gray-300 hover:text-red-500 transition-colors disabled:opacity-50"
									title="Delete comment"
								>
									<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
										<path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
									</svg>
								</button>
							)}
						</div>
					</div>

					{/* Body with @mentions highlighted */}
					<p className="text-sm text-gray-700 mt-1 whitespace-pre-wrap break-words">
						{renderBody(comment.body)}
					</p>
				</div>
			</div>

			{/* Inline reply form */}
			{showReplyForm && (
				<div className="mt-3 ml-11">
					<CommentForm
						skillId={skillId}
						parentId={comment.id}
						placeholder={`Reply to ${displayName}...`}
						autoFocus
						onSubmitted={(reply) => {
							onReplySubmitted(reply, comment.id);
							setShowReplyForm(false);
						}}
						onCancel={() => setShowReplyForm(false)}
					/>
				</div>
			)}
		</div>
	);
}

// ── CommentThread (top-level comment + collapsible replies) ──

function CommentThread({
	comment,
	currentUserId,
	isAdmin,
	isSignedIn,
	skillId,
	onDelete,
}: {
	comment: Comment;
	currentUserId: string | null;
	isAdmin: boolean;
	isSignedIn: boolean;
	skillId: string;
	onDelete: (commentId: string, parentId: string | null) => void;
}) {
	const [replies, setReplies] = useState<Comment[]>([]);
	const [expanded, setExpanded] = useState(false);
	const [loadingReplies, setLoadingReplies] = useState(false);
	const [localReplyCount, setLocalReplyCount] = useState(comment.replyCount);

	async function toggleReplies() {
		if (expanded) {
			setExpanded(false);
			return;
		}

		// Fetch replies if we haven't yet or if count changed
		if (replies.length === 0 || replies.length !== localReplyCount) {
			setLoadingReplies(true);
			try {
				const res = await fetch(`/api/v1/comments?parentId=${comment.id}`);
				if (res.ok) {
					const data = await res.json();
					setReplies(data.replies ?? []);
				}
			} catch {
				// silently fail
			} finally {
				setLoadingReplies(false);
			}
		}
		setExpanded(true);
	}

	function handleReplySubmitted(reply: Comment, _parentId: string) {
		// Optimistically add reply and increment count
		setReplies((prev) => [...prev, reply]);
		setLocalReplyCount((prev) => prev + 1);
		setExpanded(true);
	}

	function handleDelete(commentId: string, parentId: string | null) {
		if (parentId) {
			// Deleting a reply
			setReplies((prev) => prev.filter((r) => r.id !== commentId));
			setLocalReplyCount((prev) => Math.max(0, prev - 1));
		}
		onDelete(commentId, parentId);
	}

	return (
		<div>
			{/* Parent comment */}
			<CommentItem
				comment={comment}
				currentUserId={currentUserId}
				isAdmin={isAdmin}
				isSignedIn={isSignedIn}
				skillId={skillId}
				onDelete={handleDelete}
				onReplySubmitted={handleReplySubmitted}
			/>

			{/* Reply thread toggle */}
			{localReplyCount > 0 && (
				<button
					onClick={toggleReplies}
					disabled={loadingReplies}
					className="ml-11 mt-1 text-xs text-gray-400 hover:text-[#e8654a] transition-colors flex items-center gap-1"
				>
					{loadingReplies ? (
						"Loading..."
					) : expanded ? (
						<>
							<svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
								<path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
							</svg>
							Hide {localReplyCount} {localReplyCount === 1 ? "reply" : "replies"}
						</>
					) : (
						<>
							<svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
								<path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
							</svg>
							Show {localReplyCount} {localReplyCount === 1 ? "reply" : "replies"}
						</>
					)}
				</button>
			)}

			{/* Replies list */}
			{expanded && replies.length > 0 && (
				<div className="ml-10 mt-2 pl-4 border-l-2 border-gray-200 space-y-2">
					{replies.map((reply) => (
						<CommentItem
							key={reply.id}
							comment={reply}
							currentUserId={currentUserId}
							isAdmin={isAdmin}
							isSignedIn={isSignedIn}
							skillId={skillId}
							onDelete={handleDelete}
							onReplySubmitted={() => {}} // replies can't have replies (1 level only)
						/>
					))}
				</div>
			)}
		</div>
	);
}

// ── Main CommentsSection ──

export function CommentsSection({
	skillId,
	initialComments,
	initialPagination,
	isSignedIn,
	currentUserId,
	isAdmin,
}: CommentsSectionProps) {
	const [commentsList, setCommentsList] = useState<Comment[]>(initialComments);
	const [pagination, setPagination] = useState<Pagination>(initialPagination);
	const [loadingPage, setLoadingPage] = useState(false);

	const fetchPage = useCallback(async (page: number) => {
		setLoadingPage(true);
		try {
			const res = await fetch(`/api/v1/comments?skillId=${skillId}&page=${page}`);
			if (!res.ok) throw new Error("Failed to load comments");
			const data = await res.json();
			setCommentsList(data.comments);
			setPagination(data.pagination);
		} catch {
			// silently fail — keep existing comments
		} finally {
			setLoadingPage(false);
		}
	}, [skillId]);

	function handleTopLevelSubmitted(comment: Comment) {
		setCommentsList((prev) => [comment, ...prev]);
		setPagination((prev) => ({
			...prev,
			totalCount: prev.totalCount + 1,
		}));
	}

	function handleDelete(commentId: string, parentId: string | null) {
		if (!parentId) {
			// Deleting a top-level comment — remove from list
			setCommentsList((prev) => prev.filter((c) => c.id !== commentId));
			setPagination((prev) => ({
				...prev,
				totalCount: Math.max(0, prev.totalCount - 1),
			}));
		}
		// Reply deletions are handled inside CommentThread
	}

	return (
		<div className="mb-8">
			<h2 className="text-xl font-semibold text-gray-900 mb-4">
				Discussion
				{pagination.totalCount > 0 && (
					<span className="text-sm font-normal text-gray-400 ml-2">
						({pagination.totalCount})
					</span>
				)}
			</h2>

			{/* Comment form or sign-in prompt */}
			{isSignedIn ? (
				<CommentForm
					skillId={skillId}
					placeholder="Share your thoughts on this skill..."
					onSubmitted={handleTopLevelSubmitted}
				/>
			) : (
				<div className="mb-6 p-4 rounded-xl border border-gray-200 bg-white text-center">
					<p className="text-sm text-gray-500">
						Sign in to join the discussion.
					</p>
				</div>
			)}

			{/* Comments list */}
			{commentsList.length === 0 ? (
				<div className="p-6 rounded-xl border border-gray-200 bg-white text-center text-gray-400 text-sm">
					No comments yet. Be the first to share your thoughts.
				</div>
			) : (
				<div className={`space-y-3 ${loadingPage ? "opacity-50" : ""}`}>
					{commentsList.map((comment) => (
						<CommentThread
							key={comment.id}
							comment={comment}
							currentUserId={currentUserId}
							isAdmin={isAdmin}
							isSignedIn={isSignedIn}
							skillId={skillId}
							onDelete={handleDelete}
						/>
					))}
				</div>
			)}

			{/* Pagination (top-level comments only) */}
			{pagination.totalPages > 1 && (
				<div className="flex items-center justify-between mt-4">
					<div className="text-xs text-gray-400">
						Page {pagination.page} of {pagination.totalPages}
					</div>
					<div className="flex gap-2">
						{pagination.hasPrev ? (
							<button
								onClick={() => fetchPage(pagination.page - 1)}
								disabled={loadingPage}
								className="text-xs px-3 py-1.5 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50"
							>
								Previous
							</button>
						) : (
							<span className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-300 cursor-not-allowed">
								Previous
							</span>
						)}
						{pagination.hasNext ? (
							<button
								onClick={() => fetchPage(pagination.page + 1)}
								disabled={loadingPage}
								className="text-xs px-3 py-1.5 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-50"
							>
								Next
							</button>
						) : (
							<span className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-300 cursor-not-allowed">
								Next
							</span>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
