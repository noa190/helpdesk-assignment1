import { Link } from 'react-router'

export default function NotFoundPage() {
  return (
    <section className="space-y-3">
      <h1 className="text-2xl font-bold">הדף לא נמצא</h1>
      <Link to="/" className="text-primary underline">
        חזרה ללוח הבקרה
      </Link>
    </section>
  )
}
