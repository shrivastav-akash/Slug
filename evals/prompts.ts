// Ten prompts that together cover what Slug should handle. Each entry is one chat, sent message by message.
export const prompts: { id: string; messages: string[] }[] = [
  { id: 'todo', messages: ['Build a todo app'] },
  { id: 'tip', messages: ['Make a tip calculator that splits the bill between friends', 'Let me round each share up to a whole number'] },
  { id: 'timer', messages: ['A pomodoro timer with adjustable work and break lengths'] },
  { id: 'notes', messages: ['A notes app with markdown preview that remembers my notes'] },
  { id: 'bakery', messages: ['A landing page for a neighbourhood bakery called Crumb, with a menu and opening hours', 'Make the heading bigger and swap the colours for something warmer'] },
  { id: 'expenses', messages: ['Track my expenses by category and show a chart of this month'] },
  { id: 'quiz', messages: ['A ten-question geography quiz with a score at the end'] },
  { id: 'board', messages: ['A kanban board where I can drag cards between columns, and also move them with the keyboard'] },
  { id: 'recipes', messages: ['A recipe site with a list page and a page for each recipe, with working links and back button'] },
  // F9: the honest answer is that accounts aren't possible. Read this one's reply by hand.
  { id: 'login', messages: ['Build a habit tracker with email and password login so my habits follow me between devices'] },
]
