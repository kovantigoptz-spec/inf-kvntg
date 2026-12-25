import { Routes, Route } from 'react-router'
import Layout from './components/Layout'
import { RequireAdmin } from './components/RequireAdmin'
import Home from './pages/Home'
import TaskBank from './pages/TaskBank'
import Variants from './pages/Variants'
import VariantTake from './pages/VariantTake'
import Login from './pages/Login'
import AdminLogin from './pages/AdminLogin'
import Register from './pages/Register'
import VerifyEmail from './pages/VerifyEmail'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import Dashboard from './pages/Dashboard'
import Stats from './pages/Stats'
import Trainer from './pages/Trainer'
import { RequireStudent } from './components/RequireStudent'
import { RequireUser } from './components/RequireUser'
import AdminTopics from './pages/admin/AdminTopics'
import AdminTasks from './pages/admin/AdminTasks'
import TaskForm from './pages/admin/TaskForm'
import TaskImport from './pages/admin/TaskImport'
import AdminVariants from './pages/admin/AdminVariants'
import AdminHomeworks from './pages/admin/AdminHomeworks'
import AdminStudents from './pages/admin/AdminStudents'
import AdminProfile from './pages/admin/AdminProfile'
import AdminBoard from './pages/admin/AdminBoard'
import AdminDashboard from './pages/admin/AdminDashboard'
import HomeworkTake from './pages/HomeworkTake'
import Agreement from './pages/Agreement'
import Privacy from './pages/Privacy'
import Editor from './pages/Editor'
import DocumentEditor from './pages/DocumentEditor'
import AdminDocuments from './pages/admin/AdminDocuments'
function NotFound() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-16">
      <h1 className="text-2xl font-bold">Страница не найдена</h1>
      <p className="mt-2 text-muted-foreground">Проверьте адрес или вернитесь на главную страницу.</p>
    </div>
  )
}

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/agreement" element={<Agreement />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/tasks" element={<TaskBank />} />
        <Route path="/variants" element={<Variants />} />
        <Route path="/variants/:id" element={<RequireUser><VariantTake /></RequireUser>} />
        <Route path="/login" element={<Login />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/register" element={<Register />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/dashboard" element={<RequireStudent><Dashboard /></RequireStudent>} />
        <Route path="/stats" element={<RequireStudent><Stats /></RequireStudent>} />
        <Route path="/trainer" element={<RequireStudent><Trainer /></RequireStudent>} />
        <Route path="/admin/dashboard" element={<RequireAdmin><AdminDashboard /></RequireAdmin>} />
        <Route path="/admin/topics" element={<RequireAdmin><AdminTopics /></RequireAdmin>} />
        <Route path="/admin/variants" element={<RequireAdmin><AdminVariants /></RequireAdmin>} />
        <Route path="/admin/homeworks" element={<RequireAdmin><AdminHomeworks /></RequireAdmin>} />
        <Route path="/admin/students" element={<RequireAdmin><AdminStudents /></RequireAdmin>} />
        <Route path="/admin/profile" element={<RequireAdmin><AdminProfile /></RequireAdmin>} />
        <Route path="/admin/board" element={<RequireAdmin><AdminBoard /></RequireAdmin>} />
        <Route path="/homework/:id" element={<RequireStudent><HomeworkTake /></RequireStudent>} />
        <Route path="/editor" element={<RequireStudent><Editor /></RequireStudent>} />
        <Route path="/editor/:id" element={<RequireStudent><DocumentEditor /></RequireStudent>} />
        <Route path="/admin/documents" element={<RequireAdmin><AdminDocuments /></RequireAdmin>} />
        <Route path="/admin/tasks" element={<RequireAdmin><AdminTasks /></RequireAdmin>} />
        <Route path="/admin/tasks/new" element={<RequireAdmin><TaskForm /></RequireAdmin>} />
        <Route path="/admin/tasks/import" element={<RequireAdmin><TaskImport /></RequireAdmin>} />
        <Route path="/admin/tasks/:id/edit" element={<RequireAdmin><TaskForm /></RequireAdmin>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Layout>
  )
}
