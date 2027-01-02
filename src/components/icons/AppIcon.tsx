import React from 'react';
import { colors } from '../../theme/colors';
import {
  Home,
  ReceiptText,
  Wallet,
  Users,
  User,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Landmark,
  Utensils,
  Bus,
  Car,
  ShoppingBag,
  ShoppingCart,
  HeartPulse,
  Zap,
  Film,
  Gift,
  Plane,
  Laptop,
  Smartphone,
  Tablet,
  Key,
  Mail,
  AlertTriangle,
  Plus,
  Minus,
  Search,
  SlidersHorizontal,
  X,
  Check,
  Trash2,
  Pencil,
  Calendar,
  Eye,
  EyeOff,
  Bell,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Lightbulb,
  Shield,
  BadgeCheck,
  Lock,
  LogOut,
  CircleHelp,
  Share2,
  Coffee,
  GraduationCap,
  Tag,
  CircleAlert,
  Info,
  HelpCircle,
  BarChart3,
  Flag,
  MoreVertical,
  Sun,
  Moon,
  QrCode,
  UserPlus,
  UserCheck,
  UserX,
  Ban,
  Link,
  Copy,
  Archive,
  RotateCcw,
  MessageSquare,
  Settings,
  Receipt,
  Percent,
  Hash,
  Scale,
  ListChecks,
  ArrowLeftRight,
  ArrowUpDown,
  BookUser,
  ContactRound,
  Repeat,
  Filter,
  Heart,
  Sparkles,
  Clock,
  Crown,
  Send,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  Camera,
  ArrowLeft,
  BellOff,
  Fuel,
  Pill,
  ShoppingBasket,
  Dumbbell,
  HandCoins,
  TrendingUp,
  Briefcase,
  LucideProps,
} from 'lucide-react-native';

export type AppIconName =
  | 'Home'
  | 'ReceiptText'
  | 'Wallet'
  | 'Users'
  | 'User'
  | 'ArrowDownLeft'
  | 'ArrowUpRight'
  | 'Banknote'
  | 'Landmark'
  | 'Utensils'
  | 'Bus'
  | 'Car'
  | 'ShoppingBag'
  | 'ShoppingCart'
  | 'HeartPulse'
  | 'Zap'
  | 'Film'
  | 'Gift'
  | 'Plane'
  | 'Laptop'
  | 'Smartphone'
  | 'Tablet'
  | 'Key'
  | 'Mail'
  | 'AlertTriangle'
  | 'Plus'
  | 'Minus'
  | 'Search'
  | 'SlidersHorizontal'
  | 'X'
  | 'Check'
  | 'Trash2'
  | 'Pencil'
  | 'Calendar'
  | 'Eye'
  | 'EyeOff'
  | 'Bell'
  | 'ChevronRight'
  | 'ChevronLeft'
  | 'ChevronDown'
  | 'ChevronUp'
  | 'ArrowUp'
  | 'ArrowDown'
  | 'ArrowRight'
  | 'Lightbulb'
  | 'Shield'
  | 'BadgeCheck'
  | 'Lock'
  | 'LogOut'
  | 'CircleHelp'
  | 'Share2'
  | 'Coffee'
  | 'GraduationCap'
  | 'Tag'
  | 'CircleAlert'
  | 'Info'
  | 'HelpCircle'
  | 'BarChart3'
  | 'Flag'
  | 'MoreVertical'
  | 'Sun'
  | 'Moon'
  | 'QrCode'
  | 'UserPlus'
  | 'UserCheck'
  | 'UserX'
  | 'Ban'
  | 'Link'
  | 'Copy'
  | 'Archive'
  | 'RotateCcw'
  | 'MessageSquare'
  | 'Settings'
  | 'Receipt'
  | 'Percent'
  | 'Hash'
  | 'Scale'
  | 'ListChecks'
  | 'ArrowLeftRight'
  | 'ArrowUpDown'
  | 'BookUser'
  | 'ContactRound'
  | 'Repeat'
  | 'Filter'
  | 'Heart'
  | 'Sparkles'
  | 'Clock'
  | 'Crown'
  | 'Send'
  | 'CheckCircle2'
  | 'Flashlight'
  | 'FlashlightOff'
  | 'Camera'
  | 'ArrowLeft'
  | 'BellOff'
  | 'Fuel'
  | 'Pill'
  | 'ShoppingBasket'
  | 'Dumbbell'
  | 'HandCoins'
  | 'TrendingUp'
  | 'Briefcase';

const ICON_MAP: Record<AppIconName, React.FC<LucideProps>> = {
  Home,
  ReceiptText,
  Wallet,
  Users,
  User,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Landmark,
  Utensils,
  Bus,
  Car,
  ShoppingBag,
  ShoppingCart,
  HeartPulse,
  Zap,
  Film,
  Gift,
  Plane,
  Laptop,
  Smartphone,
  Tablet,
  Key,
  Mail,
  AlertTriangle,
  Plus,
  Minus,
  Search,
  SlidersHorizontal,
  X,
  Check,
  Trash2,
  Pencil,
  Calendar,
  Eye,
  EyeOff,
  Bell,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Lightbulb,
  Shield,
  BadgeCheck,
  Lock,
  LogOut,
  CircleHelp,
  Share2,
  Coffee,
  GraduationCap,
  Tag,
  CircleAlert,
  Info,
  HelpCircle,
  BarChart3,
  Flag,
  MoreVertical,
  Sun,
  Moon,
  QrCode,
  UserPlus,
  UserCheck,
  UserX,
  Ban,
  Link,
  Copy,
  Archive,
  RotateCcw,
  MessageSquare,
  Settings,
  Receipt,
  Percent,
  Hash,
  Scale,
  ListChecks,
  ArrowLeftRight,
  ArrowUpDown,
  BookUser,
  ContactRound,
  Repeat,
  Filter,
  Heart,
  Sparkles,
  Clock,
  Crown,
  Send,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  Camera,
  ArrowLeft,
  BellOff,
  Fuel,
  Pill,
  ShoppingBasket,
  Dumbbell,
  HandCoins,
  TrendingUp,
  Briefcase,
};

export interface AppIconProps {
  name: AppIconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  /** Colour inside the outline. */
  fill?: string;
}

export const AppIcon: React.FC<AppIconProps> = ({
  name,
  size = 20,
  color = colors.navyDeep,
  strokeWidth = 2,
  fill = 'none',
}) => {
  const IconComponent = ICON_MAP[name] || CircleHelp;
  return <IconComponent size={size} color={color} strokeWidth={strokeWidth} fill={fill} />;
};
