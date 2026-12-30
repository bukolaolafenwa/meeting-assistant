import {Result} from "./Validation"
import { useEffect, useId, useRef, useState, type ComponentProps } from "react"
import { Eye, EyeOff } from "lucide-react"

type Props = Omit<ComponentProps<"input">, "type" | "ref"> & {
  error?: string
  label: string
  labelClassName: string
}

export default function PasswordInput({ label, labelClassName, id, error, ...input }: Props) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const ref = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(false)
  const [caps,setCaps]=useState(false)
  const action = (visible ? "Hide " : "Show ") + label.toLowerCase()

  useEffect(() => {
    const form = ref.current?.form
    const hide = () => setVisible(false)
    const onVisibility = () => { if (document.hidden) hide() }
    form?.addEventListener("submit", hide)
    form?.addEventListener("reset", hide)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      form?.removeEventListener("submit", hide)
      form?.removeEventListener("reset", hide)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [])

  return (
    <div className="ma-field">
      <label htmlFor={fieldId} className={labelClassName}>{label}</label>
      <div className="relative flow-root">
        <input placeholder={label} {...input} aria-invalid={!!error}
          aria-describedby={error?fieldId+"-result":undefined}
          onKeyDown={e=>setCaps(e.getModifierState("CapsLock"))}
          onKeyUp={e=>setCaps(e.getModifierState("CapsLock"))}
          onBlur={()=>setCaps(false)} ref={ref} id={fieldId} type={visible ? "text" : "password"}
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
          style={{ ...input.style, paddingRight: "3.25rem" }} />
        <button type="button" aria-label={action} aria-controls={fieldId} title={action}
          disabled={input.disabled}
          className="absolute inset-y-0 right-1 my-auto grid h-10 w-10 cursor-pointer place-items-center rounded-lg text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-50"
          onMouseDown={event => event.preventDefault()}
          onClick={() => setVisible(previous => !previous)}>
          {visible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
        </button>
      </div>
      {caps&&<p role="status" className="mt-1 text-sm font-medium text-amber-800">Caps Lock is on</p>}
      <Result id={fieldId+"-result"} error={error}/>
    </div>
  )
}
