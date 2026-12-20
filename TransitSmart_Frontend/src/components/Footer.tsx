import { useTranslation } from "react-i18next";

export default function Footer() {
    const { t } = useTranslation();

    return (
        <footer className="bg-navy text-white py-4 mt-auto">
            <div className="container mx-auto px-4 flex flex-col gap-1 text-sm md:flex-row md:items-center md:justify-between md:gap-6">
                <p className="text-gray-300">
                    <span className="font-bold text-white">TransitSmart</span> · {t('footer.desc')}
                </p>
                <p className="text-gray-400 md:shrink-0">
                    &copy; {new Date().getFullYear()} TransitSmart. All rights reserved.
                </p>
            </div>
        </footer>
    );
}
