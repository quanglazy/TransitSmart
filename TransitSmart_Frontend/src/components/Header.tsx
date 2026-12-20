import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { User, LogOut, Menu, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "./LanguageSwitcher";

const Header = () => {
  const { isAuthenticated, user, logout, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { t } = useTranslation();

  const navLinks = [
    { to: "/", label: t("nav.searchRoute") },
    { to: "/lines", label: t("nav.searchLines") },
    { to: "/stops", label: t("nav.searchStops") },
  ];

  const handleLogout = () => {
    logout();
    setMobileMenuOpen(false);
    navigate("/login");
  };

  const closeMobileMenu = () => {
    setMobileMenuOpen(false);
  };

  return (
    <header className="bg-navy text-white shadow-lg sticky top-0 z-[999]">
      <div className="container mx-auto px-4">
        <div className="flex items-center justify-between gap-4 h-16">
          {/* Logo */}
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2 text-xl font-bold hover:text-orange transition-colors"
            onClick={closeMobileMenu}
          >
            <img
              src="/assets/web-icon/web-icon.png"
              alt="Smart Transit Logo"
              className="h-8 w-8 object-contain"
            />
            <span className="hidden sm:inline md:hidden lg:inline">HaNoi Smart Transit</span>
            <span className="sm:hidden md:inline lg:hidden">ST</span>
          </Link>

          {/* Center Navigation - Desktop Only: nằm trong hàng flex nên không bị phần bên phải đè lên */}
          <nav className="hidden md:flex flex-1 justify-center items-center gap-4 lg:gap-6">
            {navLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="hover:text-orange transition-colors font-medium whitespace-nowrap"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          {/* User Menu - Desktop */}
          <nav className="hidden md:flex min-w-0 items-center gap-4 lg:gap-6">
            <LanguageSwitcher />
            {isAuthenticated ? (
              <>
                <Link
                  to="/profile"
                  title={user?.name || user?.email}
                  className="flex min-w-0 items-center gap-2 hover:text-orange transition-colors"
                >
                  {user?.path_url ? (
                    <img
                      src={user.path_url}
                      alt={user.name || "Avatar"}
                      className="w-8 h-8 shrink-0 rounded-full object-cover border-2 border-orange"
                    />
                  ) : (
                    <User className="h-5 w-5 shrink-0" />
                  )}
                  <span className="hidden lg:inline max-w-48 truncate" data-testid="header-user-name">
                    {user?.name || user?.email}
                  </span>
                </Link>
                {isAdmin && (
                  <Link
                    to="/admin"
                    className="shrink-0 whitespace-nowrap px-4 py-2 bg-orange hover:bg-orange/90 rounded-lg font-medium transition-colors"
                  >
                    {t("nav.adminPanel")}
                  </Link>
                )}
                <button
                  onClick={handleLogout}
                  className="flex shrink-0 items-center gap-2 whitespace-nowrap hover:text-orange transition-colors cursor-pointer"
                >
                  <LogOut className="h-5 w-5" />
                  <span className="hidden lg:inline">{t("nav.logout")}</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="whitespace-nowrap hover:text-orange transition-colors"
                >
                  {t("nav.login")}
                </Link>
                <Link
                  to="/register"
                  className="whitespace-nowrap px-4 py-2 bg-orange hover:bg-orange/90 rounded-lg font-medium transition-colors"
                >
                  {t("nav.register")}
                </Link>
              </>
            )}
          </nav>

          {/* Mobile Menu Button */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? (
              <X className="h-6 w-6" />
            ) : (
              <Menu className="h-6 w-6" />
            )}
          </button>
        </div>

        {/* Mobile Navigation */}
        {mobileMenuOpen && (
          <nav className="md:hidden py-4 border-t border-white/10 animate-in slide-in-from-top duration-200">
            <div className="flex flex-col gap-3">
              {/* Navigation Links */}
              {navLinks.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  className="px-4 py-3 hover:bg-white/10 rounded-lg transition-colors text-center font-medium"
                  onClick={closeMobileMenu}
                >
                  {link.label}
                </Link>
              ))}

              {/* Separator */}
              <div className="h-px bg-white/20 my-1"></div>

              {/* Language Switcher - Mobile */}
              <div className="flex justify-center py-2">
                <LanguageSwitcher />
              </div>

              {/* Separator */}
              <div className="h-px bg-white/20 my-1"></div>

              {isAuthenticated ? (
                <>
                  <Link
                    to="/profile"
                    className="flex items-center gap-3 p-3 hover:bg-white/10 rounded-lg transition-colors"
                    onClick={closeMobileMenu}
                  >
                    {user?.path_url ? (
                      <img
                        src={user.path_url}
                        alt={user.name || "Avatar"}
                        className="w-10 h-10 rounded-full object-cover border-2 border-orange flex-shrink-0"
                      />
                    ) : (
                      <User className="h-6 w-6 flex-shrink-0" />
                    )}
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-medium truncate">
                        {user?.name || t("home.yourLocation")}
                      </span>
                      <span className="text-sm text-white/70 truncate">
                        {user?.email}
                      </span>
                    </div>
                  </Link>
                  {isAdmin && (
                    <Link
                      to="/admin"
                      className="px-4 py-3 bg-orange hover:bg-orange/90 rounded-lg font-medium transition-colors text-center"
                      onClick={closeMobileMenu}
                    >
                      {t("nav.adminPanel")}
                    </Link>
                  )}
                  <button
                    onClick={handleLogout}
                    className="flex items-center justify-center gap-3 p-3 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                  >
                    <LogOut className="h-5 w-5" />
                    <span>{t("nav.logout")}</span>
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="px-4 py-3 hover:bg-white/10 rounded-lg transition-colors text-center font-medium"
                    onClick={closeMobileMenu}
                  >
                    {t("nav.login")}
                  </Link>
                  <Link
                    to="/register"
                    className="px-4 py-3 bg-orange hover:bg-orange/90 rounded-lg font-medium transition-colors text-center"
                    onClick={closeMobileMenu}
                  >
                    {t("nav.register")}
                  </Link>
                </>
              )}
            </div>
          </nav>
        )}
      </div>
    </header>
  );
};

export default Header;

