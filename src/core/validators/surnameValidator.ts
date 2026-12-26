export function isValidSurname(value: string) {
  return /^\p{Unified_Ideograph}{1,2}$/u.test(value.trim());
}

export const surnameError = '请输入 1～2 个汉字作为姓氏';
