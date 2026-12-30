// Common mailbox syntax for Meeting Assistant. Keep in sync with the browser validator.
export function emailError(input:string){
  const email=input.trim()
  if(!email)return "Enter your email address."
  if(email.length>254)return "Use an email address of 254 characters or fewer."
  if(/\s/.test(email))return "Remove spaces from the email address."
  const [local,domain,extra]=email.split("@")
  if(domain===undefined||extra!==undefined)return "Include exactly one @ sign, as in name@example.com."
  if(!local)return "Enter the part before the @ sign."
  if(local.length>64)return "Use up to 64 characters before the @ sign."
  if(local.startsWith(".")||local.endsWith(".")||local.includes(".."))
    return "Avoid leading, trailing or consecutive dots before the @ sign."
  if(!/^[a-zA-Z0-9.!#$%&'*+/=?^_\x60{|}~-]+$/.test(local))
    return "Check the characters before the @ sign."
  const labels=domain.split(".")
  if(labels.length<2)return "Enter a complete domain after @, such as example.com."
  if(labels.some(part=>!part))return "Remove extra dots or complete the domain after @."
  if(labels.some(part=>part.length>63||!/^[a-z0-9-]+$/i.test(part)||part.startsWith("-")||part.endsWith("-")))
    return "Check the domain. Use letters, digits and internal hyphens only."
  if(!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i.test(labels[labels.length-1]))
    return "Check the domain ending, such as .com, .org or .ng."
  return ""
}

export function validEmail(value:unknown):value is string{
  return typeof value==="string"&&!emailError(value)
}
