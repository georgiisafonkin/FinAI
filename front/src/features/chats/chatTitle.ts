export function isValidChatTitle(title: string) {
  return !!title.trim() && !title.includes("\0") && Array.from(title).length <= 200;
}

export function titleFromQuestion(content: string) {
  return Array.from(content.trim()).slice(0, 80).join("");
}
