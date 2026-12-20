import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { useAuth } from "@/contexts/AuthContext";

const MainLayout = () => {
    const navigate = useNavigate();
    const { isAdmin } = useAuth();
    const { pathname } = useLocation();
    // Trang tìm lộ trình và trang bản đồ dùng toàn bộ chiều cao màn hình nên không hiện footer
    const isMapPage = pathname === "/" || pathname === "/map";

    // Redirect admin users to admin area
    useEffect(() => {
        if (isAdmin) {
            navigate('/admin', { replace: true });
        }
    }, [isAdmin, navigate]);

    return (
        <div className="min-h-screen flex flex-col bg-background font-sans antialiased">
            <Header />
            <main className="flex-1 w-full">
                <Outlet />
            </main>
            {!isMapPage && <Footer />}
        </div>
    );
};

export default MainLayout;
