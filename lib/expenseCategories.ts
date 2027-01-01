import { ExpenseCategory } from "@/types";

export const CATEGORIES: ExpenseCategory[] = [
  "Housing", "Food", "Transport", "Healthcare",
  "Entertainment", "Subscriptions", "Education", "Shopping", "Travel", "Other",
];

export const SUBCATEGORIES: Record<ExpenseCategory, string[]> = {
  Housing:       ["Rent", "Mortgage", "Utilities", "Insurance", "Maintenance", "HOA", "Other"],
  Food:          ["Grocery", "Dining Out", "Drinks", "Snacks", "Coffee", "Other"],
  Transport:     ["Gas", "Public Transit", "Parking", "Car Insurance", "Other"],
  Healthcare:    ["Doctor Visit", "Pharmacy", "Dental", "Vision", "Insurance", "Gym / Fitness", "Haircut / Salon", "Beauty / Skincare", "Other"],
  Entertainment: ["Movies / Shows", "Games", "Sports", "Events / Concerts", "Other"],
  Subscriptions: ["Streaming", "Software", "News / Media", "Membership", "Cloud Storage", "Other"],
  Education:     ["Tuition", "Books / Materials", "Online Course", "Training", "Other"],
  Shopping:      ["Clothing", "Electronics", "Furniture", "Household", "Accessories", "Other"],
  Travel:        ["Flight", "Hotel / Lodging", "Car Rental", "Rides (Lyft / Uber)", "Tours / Activities", "Travel Insurance", "Other"],
  Other:         ["Other"],
};
