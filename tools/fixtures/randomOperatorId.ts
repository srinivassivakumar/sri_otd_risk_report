export function randomOperatorId(): string {
	const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
	let result = "";
	for (let index = 0; index < 32; index++) {
		result += chars.charAt(Math.floor(Math.random() * chars.length));
	}
	return result;
}
